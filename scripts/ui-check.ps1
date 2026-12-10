[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet('help', 'start', 'restart', 'status', 'snapshot', 'focus', 'click', 'type', 'key', 'wait', 'stop', 'batch')]
    [string]$Action = 'help',
    [string]$Name,
    [string]$AutomationId,
    [string]$Text,
    [string]$Key,
    [string]$ActionsJson,
    [string]$ActionsBase64,
    [int]$Index = 1,
    [int]$TimeoutSeconds = 15,
    [int]$MaxElements = 80,
    [switch]$Commit,
    [switch]$IncludeOffscreen
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$script:RepositoryRoot = Split-Path -Parent $PSScriptRoot
$script:TemporaryRoot = Join-Path $env:TEMP 'mytasktool-ui-check'
$script:SessionFile = Join-Path $script:TemporaryRoot 'session.json'
$script:ExecutablePath = Join-Path $script:RepositoryRoot 'dist\Debug\mytasks.exe'

function Write-Json($Value) {
    ConvertTo-Json -InputObject $Value -Depth 8 -Compress | Write-Output
}

function Get-FullPath([string]$Path) {
    [System.IO.Path]::GetFullPath($Path)
}

function Test-PathInsideTemporaryRoot([string]$Path) {
    $root = (Get-FullPath $script:TemporaryRoot).TrimEnd('\') + '\'
    $candidate = Get-FullPath $Path
    return $candidate.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)
}

function Read-Session {
    if (-not (Test-Path -LiteralPath $script:SessionFile -PathType Leaf)) {
        return $null
    }
    $raw = [System.IO.File]::ReadAllText($script:SessionFile)
    return $raw | ConvertFrom-Json
}

function Write-Session($Session) {
    if (-not (Test-Path -LiteralPath $script:TemporaryRoot -PathType Container)) {
        New-Item -ItemType Directory -Path $script:TemporaryRoot -Force | Out-Null
    }
    $json = ConvertTo-Json -InputObject $Session -Depth 4
    [System.IO.File]::WriteAllText($script:SessionFile, $json, [System.Text.UTF8Encoding]::new($false))
}

function Remove-SessionFile {
    if (Test-Path -LiteralPath $script:SessionFile -PathType Leaf) {
        Remove-Item -LiteralPath $script:SessionFile -Force
    }
}

function Get-ManagedProcess($Session) {
    if (-not $Session -or -not $Session.ProcessId -or -not $Session.DatabasePath) {
        throw 'No managed UI-check session exists. Run start first.'
    }
    if (-not (Test-PathInsideTemporaryRoot ([string]$Session.DatabasePath))) {
        throw 'The recorded database is outside the UI-check temporary directory.'
    }

    $process = Get-Process -Id ([int]$Session.ProcessId) -ErrorAction SilentlyContinue
    if (-not $process) {
        return $null
    }

    $process.Refresh()
    $command = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId = $([int]$Session.ProcessId)"
    if (-not $command -or -not $command.CommandLine -or $command.CommandLine.IndexOf([string]$Session.DatabasePath, [System.StringComparison]::OrdinalIgnoreCase) -lt 0) {
        throw 'The recorded process does not match the managed temporary database.'
    }
    if ($process.Path -and (Get-FullPath $process.Path) -ne (Get-FullPath $script:ExecutablePath)) {
        throw 'The recorded process is not the Debug executable in this repository.'
    }
    return $process
}

function Get-UiRoot($Process) {
    $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    do {
        $Process.Refresh()
        if ($Process.MainWindowHandle -ne [IntPtr]::Zero) {
            return [System.Windows.Automation.AutomationElement]::FromHandle($Process.MainWindowHandle)
        }
        Start-Sleep -Milliseconds 200
    } while ([DateTime]::UtcNow -lt $deadline)
    throw 'The application window did not become available before the timeout.'
}

function Get-MatchingElements($Root, [string]$ExactName, [string]$ExactAutomationId) {
    $conditions = @()
    if (-not [string]::IsNullOrEmpty($ExactName)) {
        $conditions += [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::NameProperty,
            $ExactName)
    }
    if (-not [string]::IsNullOrEmpty($ExactAutomationId)) {
        $conditions += [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::AutomationIdProperty,
            $ExactAutomationId)
    }
    if ($conditions.Count -eq 0) {
        throw 'Provide Name or AutomationId to identify a UI element.'
    }

    if ($conditions.Count -eq 1) {
        $condition = $conditions[0]
    } else {
        $condition = [System.Windows.Automation.AndCondition]::new([System.Windows.Automation.Condition[]]$conditions)
    }
    return $Root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
}

function Select-UiElement($Root, [string]$ExactName, [string]$ExactAutomationId, [int]$Occurrence = 1) {
    $matches = @(Get-MatchingElements $Root $ExactName $ExactAutomationId)
    if ($matches.Count -eq 0) {
        throw 'No UI element matched the requested selector.'
    }
    if ($Occurrence -lt 1 -or $Occurrence -gt $matches.Count) {
        throw "Selector matched $($matches.Count) element(s); Index must be between 1 and $($matches.Count)."
    }
    return $matches[$Occurrence - 1]
}

function Set-ApplicationForeground($Process) {
    $shell = New-Object -ComObject WScript.Shell
    if (-not $shell.AppActivate([int]$Process.Id)) {
        throw 'Could not activate the managed application window.'
    }
}

function Invoke-PhysicalClick($Process, $Element) {
    Set-ApplicationForeground $Process
    $current = $Element.Current
    if ($current.IsOffscreen) { throw 'The selected UI element is offscreen.' }
    try {
        $point = $Element.GetClickablePoint()
    } catch {
        $bounds = $current.BoundingRectangle
        if ($bounds.IsEmpty -or $bounds.Width -le 0 -or $bounds.Height -le 0) {
            throw 'The selected UI element has no clickable screen position.'
        }
        $point = [System.Windows.Point]::new($bounds.Left + ($bounds.Width / 2), $bounds.Top + ($bounds.Height / 2))
    }
    if (-not [MyTaskToolUiCheckNativeInput]::SetCursorPos([int]$point.X, [int]$point.Y)) {
        throw 'Could not move the pointer to the selected UI element.'
    }
    [MyTaskToolUiCheckNativeInput]::MouseEvent(0x0002, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 40
    [MyTaskToolUiCheckNativeInput]::MouseEvent(0x0004, [UIntPtr]::Zero)
}

function Send-ApplicationKey($Process, [string]$KeySequence) {
    if ([string]::IsNullOrEmpty($KeySequence)) {
        throw 'Provide Key as a Windows SendKeys sequence.'
    }
    Set-ApplicationForeground $Process
    [System.Windows.Forms.SendKeys]::SendWait($KeySequence)
}

function Show-Help {
    @(
        'Usage: .\scripts\ui-check.ps1 <action> [options]',
        'Actions: start, restart, status, snapshot, focus, click, type, key, wait, stop, batch',
        'Selectors: -Name <exact accessible name> or -AutomationId <id>',
        'Examples:',
        '  .\scripts\ui-check.ps1 start',
        '  .\scripts\ui-check.ps1 restart',
        '  .\scripts\ui-check.ps1 snapshot',
        '  Snapshot elements include hasKeyboardFocus and toggleState when UI Automation exposes them.',
        '  .\scripts\ui-check.ps1 click -Name "<button name from snapshot>"',
        '  .\scripts\ui-check.ps1 type -Name "<editable control name>" -Text "example" -Commit',
        '  .\scripts\ui-check.ps1 key -Key "s"',
        '  .\scripts\ui-check.ps1 wait -Name "<visible text>" -TimeoutSeconds 10',
        '  .\scripts\ui-check.ps1 batch -ActionsBase64 <base64-encoded JSON array>',
        '  Batch accepts status, snapshot, focus, click, type, key, and wait; it stops at the first failure.',
        '  .\scripts\ui-check.ps1 stop',
        'All app launches use a fresh database under the system temporary directory.'
    ) | ForEach-Object { Write-Output $_ }
}

try {
    if (-not $env:TEMP) {
        throw 'The TEMP environment variable is not set.'
    }
    Add-Type -AssemblyName UIAutomationClient
    Add-Type -AssemblyName UIAutomationTypes
    Add-Type -AssemblyName System.Windows.Forms
    if (-not ('MyTaskToolUiCheckNativeInput' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class MyTaskToolUiCheckNativeInput
{
    [StructLayout(LayoutKind.Sequential)]
    private struct KeyboardInput
    {
        public ushort VirtualKey;
        public ushort ScanCode;
        public uint Flags;
        public uint Time;
        public UIntPtr ExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct MouseInput
    {
        public int X;
        public int Y;
        public uint MouseData;
        public uint Flags;
        public uint Time;
        public UIntPtr ExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct HardwareInput
    {
        public uint Message;
        public ushort LowParameter;
        public ushort HighParameter;
    }

    [StructLayout(LayoutKind.Explicit)]
    private struct InputUnion
    {
        [FieldOffset(0)]
        public KeyboardInput Keyboard;
        [FieldOffset(0)]
        public MouseInput Mouse;
        [FieldOffset(0)]
        public HardwareInput Hardware;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Input
    {
        public uint Type;
        public InputUnion Union;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint count, Input[] inputs, int size);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool SetCursorPos(int x, int y);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extraInfo);

    public static void MouseEvent(uint flags, UIntPtr extraInfo)
    {
        mouse_event(flags, 0, 0, 0, extraInfo);
    }

    public static void SendUnicodeText(string text)
    {
        var inputs = new Input[text.Length * 2];
        for (var index = 0; index < text.Length; index++)
        {
            var down = new Input { Type = 1, Union = new InputUnion { Keyboard = new KeyboardInput { ScanCode = text[index], Flags = 0x0004 } } };
            var up = new Input { Type = 1, Union = new InputUnion { Keyboard = new KeyboardInput { ScanCode = text[index], Flags = 0x0006 } } };
            inputs[index * 2] = down;
            inputs[index * 2 + 1] = up;
        }
        if (inputs.Length > 0 && SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) != inputs.Length)
        {
            throw new InvalidOperationException("Could not send Unicode text to the focused control.");
        }
    }
}
'@
    }

    function Invoke-UiCheckAction {
        param(
            [string]$Action,
            [string]$Name,
            [string]$AutomationId,
            [string]$Text,
            [string]$Key,
            [int]$Index = 1,
            [int]$TimeoutSeconds = 15,
            [int]$MaxElements = 80,
            [switch]$Commit,
            [switch]$IncludeOffscreen,
            [string]$ActionsJson,
            [string]$ActionsBase64
        )

        switch ($Action) {
        'help' {
            Show-Help
        }
        'start' {
            if (-not (Test-Path -LiteralPath $script:ExecutablePath -PathType Leaf)) {
                throw "Debug executable not found: $script:ExecutablePath"
            }
            $runningApps = @(Get-CimInstance -ClassName Win32_Process -Filter "Name = 'mytasks.exe'")
            if ($runningApps.Count -gt 0) {
                throw 'mytasks.exe is already running. Close it normally before starting an isolated UI-check session.'
            }

            $oldSession = Read-Session
            if ($oldSession) {
                if (-not (Test-PathInsideTemporaryRoot ([string]$oldSession.DatabasePath))) {
                    throw 'A stale session record points outside the UI-check temporary directory; it was left untouched.'
                }
                Remove-SessionFile
            }

            if (-not (Test-Path -LiteralPath $script:TemporaryRoot -PathType Container)) {
                New-Item -ItemType Directory -Path $script:TemporaryRoot -Force | Out-Null
            }
            $sessionId = [Guid]::NewGuid().ToString('N')
            $sessionDirectory = Join-Path $script:TemporaryRoot $sessionId
            New-Item -ItemType Directory -Path $sessionDirectory | Out-Null
            $databasePath = Join-Path $sessionDirectory 'data.sqlite3'
            $arguments = '--database-path "{0}"' -f $databasePath
            $process = Start-Process -FilePath $script:ExecutablePath -ArgumentList $arguments -PassThru
            $session = [PSCustomObject]@{
                SessionId = $sessionId
                ProcessId = $process.Id
                DatabasePath = $databasePath
                StartedAt = [DateTime]::UtcNow.ToString('o')
            }
            Write-Session $session

            try {
                $null = Get-UiRoot $process
            } catch {
                $process.Refresh()
                if (-not $process.HasExited) {
                    $null = $process.CloseMainWindow()
                    $null = $process.WaitForExit(5000)
                }
                Remove-SessionFile
                throw
            }

            Write-Json ([PSCustomObject]@{
                action = 'start'
                sessionId = $session.SessionId
                processId = $session.ProcessId
                databasePath = $session.DatabasePath
            })
        }
        'status' {
            $session = Read-Session
            if (-not $session) {
                Write-Json ([PSCustomObject]@{ running = $false; sessionId = $null; processId = $null; databasePath = $null })
            } else {
                $process = Get-ManagedProcess $session
                Write-Json ([PSCustomObject]@{
                    running = [bool]$process
                    sessionId = $session.SessionId
                    processId = $session.ProcessId
                    databasePath = $session.DatabasePath
                })
            }
        }
        'restart' {
            $session = Read-Session
            if (-not $session) { throw 'No managed UI-check session exists. Run start first.' }
            $process = Get-ManagedProcess $session
            if ($process) {
                if (-not $process.CloseMainWindow()) {
                    throw 'Could not request a normal window close; the process was not force-terminated.'
                }
                if (-not $process.WaitForExit(10000)) {
                    throw 'The application did not close within 10 seconds; it was not force-terminated.'
                }
            }
            if (-not (Test-Path -LiteralPath $script:ExecutablePath -PathType Leaf)) {
                throw "Debug executable not found: $script:ExecutablePath"
            }

            $deadline = [DateTime]::UtcNow.AddSeconds(5)
            do {
                $runningApps = @(Get-CimInstance -ClassName Win32_Process -Filter "Name = 'mytasks.exe'")
                if ($runningApps.Count -eq 0) { break }
                Start-Sleep -Milliseconds 200
            } while ([DateTime]::UtcNow -lt $deadline)
            if ($runningApps.Count -gt 0) {
                throw 'Another mytasks.exe process is running. The temporary database was not reopened.'
            }

            $arguments = '--database-path "{0}"' -f $session.DatabasePath
            $process = Start-Process -FilePath $script:ExecutablePath -ArgumentList $arguments -PassThru
            $session.ProcessId = $process.Id
            $session | Add-Member -MemberType NoteProperty -Name RestartedAt -Value ([DateTime]::UtcNow.ToString('o')) -Force
            Write-Session $session
            try {
                $null = Get-UiRoot $process
            } catch {
                $process.Refresh()
                if (-not $process.HasExited) {
                    $null = $process.CloseMainWindow()
                    $null = $process.WaitForExit(5000)
                }
                throw
            }
            Write-Json ([PSCustomObject]@{
                action = 'restart'
                sessionId = $session.SessionId
                processId = $session.ProcessId
                databasePath = $session.DatabasePath
            })
        }
        'snapshot' {
            if ($MaxElements -lt 1 -or $MaxElements -gt 300) {
                throw 'MaxElements must be between 1 and 300.'
            }
            $session = Read-Session
            $process = Get-ManagedProcess $session
            if (-not $process) { throw 'The managed application process is not running.' }
            $root = Get-UiRoot $process
            $elements = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Automation]::ControlViewCondition)
            $items = @()
            foreach ($element in $elements) {
                try {
                    $current = $element.Current
                    if (-not $IncludeOffscreen -and $current.IsOffscreen) { continue }
                    if ($Name -and $current.Name -notlike "*$Name*") { continue }
                    if ($AutomationId -and $current.AutomationId -ne $AutomationId) { continue }
                    $value = $null
                    try {
                        $valuePattern = $element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
                        $value = [string]$valuePattern.Current.Value
                    } catch {
                    }
                    $toggleState = $null
                    try {
                        $togglePattern = $element.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
                        $toggleState = [string]$togglePattern.Current.ToggleState
                    } catch {
                    }
                    $items += [PSCustomObject]@{
                        type = $current.ControlType.ProgrammaticName
                        name = $current.Name
                        automationId = $current.AutomationId
                        className = $current.ClassName
                        enabled = $current.IsEnabled
                        hasKeyboardFocus = $current.HasKeyboardFocus
                        value = $value
                        toggleState = $toggleState
                    }
                } catch {
                }
            }
            $visibleItems = @($items | Select-Object -First $MaxElements)
            Write-Json ([PSCustomObject]@{
                processId = $process.Id
                total = $items.Count
                truncated = ($items.Count -gt $MaxElements)
                elements = $visibleItems
            })
        }
        'focus' {
            $session = Read-Session
            $process = Get-ManagedProcess $session
            if (-not $process) { throw 'The managed application process is not running.' }
            $root = Get-UiRoot $process
            $element = Select-UiElement $root $Name $AutomationId $Index
            try {
                $element.SetFocus()
            } catch {
                Invoke-PhysicalClick $process $element
            }
            Write-Json ([PSCustomObject]@{ action = 'focus'; name = $element.Current.Name; automationId = $element.Current.AutomationId })
        }
        'click' {
            $session = Read-Session
            $process = Get-ManagedProcess $session
            if (-not $process) { throw 'The managed application process is not running.' }
            $root = Get-UiRoot $process
            $element = Select-UiElement $root $Name $AutomationId $Index
            try {
                $pattern = $element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
                $pattern.Invoke()
            } catch {
                try {
                    $pattern = $element.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern)
                    $pattern.Select()
                } catch {
                    try {
                        $pattern = $element.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
                        $pattern.Toggle()
                    } catch {
                        Invoke-PhysicalClick $process $element
                    }
                }
            }
            Write-Json ([PSCustomObject]@{ action = 'click'; name = $element.Current.Name; automationId = $element.Current.AutomationId })
        }
        'type' {
            if ($null -eq $Text) { throw 'Provide Text for the type action.' }
            $session = Read-Session
            $process = Get-ManagedProcess $session
            if (-not $process) { throw 'The managed application process is not running.' }
            $root = Get-UiRoot $process
            $element = Select-UiElement $root $Name $AutomationId $Index
            if ($element.Current.ControlType -eq [System.Windows.Automation.ControlType]::ComboBox) {
                Invoke-PhysicalClick $process $element
                [MyTaskToolUiCheckNativeInput]::SendUnicodeText($Text)
                [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
            } else {
                try {
                    $pattern = $element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
                    if ($pattern.Current.IsReadOnly) { throw 'The selected UI element is read-only.' }
                    $pattern.SetValue($Text)
                } catch {
                    if ($_.Exception.Message -eq 'The selected UI element is read-only.') { throw }
                    Invoke-PhysicalClick $process $element
                    [System.Windows.Forms.SendKeys]::SendWait('^a')
                    [MyTaskToolUiCheckNativeInput]::SendUnicodeText($Text)
                }
            }
            if ($Commit) { Send-ApplicationKey $process '{TAB}' }
            Write-Json ([PSCustomObject]@{ action = 'type'; name = $element.Current.Name; committed = [bool]$Commit })
        }
        'key' {
            $session = Read-Session
            $process = Get-ManagedProcess $session
            if (-not $process) { throw 'The managed application process is not running.' }
            if ($Name -or $AutomationId) {
                $root = Get-UiRoot $process
                $element = Select-UiElement $root $Name $AutomationId $Index
                $element.SetFocus()
            }
            Send-ApplicationKey $process $Key
            Write-Json ([PSCustomObject]@{ action = 'key'; key = $Key })
        }
        'wait' {
            if ($TimeoutSeconds -lt 1 -or $TimeoutSeconds -gt 120) {
                throw 'TimeoutSeconds must be between 1 and 120.'
            }
            $session = Read-Session
            $process = Get-ManagedProcess $session
            if (-not $process) { throw 'The managed application process is not running.' }
            $root = Get-UiRoot $process
            $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
            $matches = @()
            do {
                try {
                    $matches = @(Get-MatchingElements $root $Name $AutomationId)
                } catch {
                    if (-not $Name -and -not $AutomationId) { throw }
                }
                if ($matches.Count -gt 0) { break }
                Start-Sleep -Milliseconds 200
            } while ([DateTime]::UtcNow -lt $deadline)
            if ($matches.Count -eq 0) { throw 'The requested UI element did not appear before the timeout.' }
            $element = $matches[0]
            Write-Json ([PSCustomObject]@{ action = 'wait'; count = $matches.Count; name = $element.Current.Name; automationId = $element.Current.AutomationId })
        }
        'stop' {
            $session = Read-Session
            if (-not $session) {
                Write-Json ([PSCustomObject]@{ action = 'stop'; running = $false; message = 'No managed session exists.' })
            } else {
                $process = Get-ManagedProcess $session
                if ($process) {
                    if (-not $process.CloseMainWindow()) {
                        throw 'Could not request a normal window close; the process was not force-terminated.'
                    }
                    if (-not $process.WaitForExit(10000)) {
                        throw 'The application did not close within 10 seconds; it was not force-terminated.'
                    }
                }
                Remove-SessionFile
                Write-Json ([PSCustomObject]@{
                    action = 'stop'
                    running = $false
                    databasePath = $session.DatabasePath
                    temporaryDataPreserved = $true
                })
            }
        }
        'batch' {
            if (-not [string]::IsNullOrWhiteSpace($ActionsJson) -and -not [string]::IsNullOrWhiteSpace($ActionsBase64)) {
                throw 'Provide either ActionsJson or ActionsBase64, not both.'
            }
            if (-not [string]::IsNullOrWhiteSpace($ActionsBase64)) {
                try {
                    $ActionsJson = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($ActionsBase64))
                } catch {
                    throw 'ActionsBase64 must contain valid Base64-encoded UTF-8 JSON.'
                }
            }
            if ([string]::IsNullOrWhiteSpace($ActionsJson)) {
                throw 'Provide a JSON array with ActionsJson or ActionsBase64 for the batch action.'
            }
            if (-not $ActionsJson.TrimStart().StartsWith('[')) {
                throw 'ActionsJson must be a JSON array.'
            }

            try {
                $parsedItems = ConvertFrom-Json -InputObject $ActionsJson -ErrorAction Stop
                if ($parsedItems -is [array]) {
                    $batchItems = $parsedItems
                } else {
                    $batchItems = @($parsedItems)
                }
            } catch {
                throw "ActionsJson is not valid JSON: $($_.Exception.Message)"
            }
            if ($batchItems.Count -eq 0) {
                throw 'ActionsJson must contain at least one action.'
            }

            $allowedBatchActions = @('status', 'snapshot', 'focus', 'click', 'type', 'key', 'wait')
            $allowedProperties = @('action', 'name', 'automationId', 'text', 'key', 'index', 'timeoutSeconds', 'maxElements', 'commit', 'includeOffscreen')
            $results = @()
            for ($batchIndex = 0; $batchIndex -lt $batchItems.Count; $batchIndex++) {
                $item = $batchItems[$batchIndex]
                $itemNumber = $batchIndex + 1
                if ($null -eq $item -or $item -isnot [System.Management.Automation.PSCustomObject]) {
                    $itemType = if ($null -eq $item) { 'null' } else { $item.GetType().FullName }
                    throw "Batch item $itemNumber must be a JSON object; received $itemType."
                }

                $unknownProperties = @($item.PSObject.Properties.Name | Where-Object { $_ -notin $allowedProperties })
                if ($unknownProperties.Count -gt 0) {
                    throw "Batch item $itemNumber contains unsupported property: $($unknownProperties -join ', ')."
                }
                if ([string]::IsNullOrWhiteSpace([string]$item.action) -or $item.action -notin $allowedBatchActions) {
                    throw "Batch item $itemNumber action must be one of: $($allowedBatchActions -join ', ')."
                }

                try {
                    $itemResult = Invoke-UiCheckAction `
                        -Action ([string]$item.action) `
                        -Name ([string]$item.name) `
                        -AutomationId ([string]$item.automationId) `
                        -Text ([string]$item.text) `
                        -Key ([string]$item.key) `
                        -Index $(if ($null -ne $item.index) { [int]$item.index } else { 1 }) `
                        -TimeoutSeconds $(if ($null -ne $item.timeoutSeconds) { [int]$item.timeoutSeconds } else { 15 }) `
                        -MaxElements $(if ($null -ne $item.maxElements) { [int]$item.maxElements } else { 80 }) `
                        -Commit:([bool]$item.commit) `
                        -IncludeOffscreen:([bool]$item.includeOffscreen)
                    if ($null -eq $itemResult) {
                        throw 'The action returned no result.'
                    }
                    $results += @($itemResult | ForEach-Object { $_ | ConvertFrom-Json -ErrorAction Stop })
                } catch {
                    Write-Json ([PSCustomObject]@{
                        action = 'batch'
                        success = $false
                        completed = $results.Count
                        failedIndex = $itemNumber
                        results = $results
                        error = $_.Exception.Message
                    })
                    throw "Batch stopped at item $itemNumber ($($item.action)): $($_.Exception.Message)"
                }
            }

            Write-Json ([PSCustomObject]@{
                action = 'batch'
                success = $true
                completed = $results.Count
                results = $results
            })
        }
        }
    }

    if ($Action -ne 'batch' -and (-not [string]::IsNullOrEmpty($ActionsJson) -or -not [string]::IsNullOrEmpty($ActionsBase64))) {
        throw 'ActionsJson and ActionsBase64 can only be used with the batch action.'
    }
    Invoke-UiCheckAction `
        -Action $Action `
        -Name $Name `
        -AutomationId $AutomationId `
        -Text $Text `
        -Key $Key `
        -Index $Index `
        -TimeoutSeconds $TimeoutSeconds `
        -MaxElements $MaxElements `
        -Commit:$Commit `
        -IncludeOffscreen:$IncludeOffscreen `
        -ActionsJson $ActionsJson `
        -ActionsBase64 $ActionsBase64
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
