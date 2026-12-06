[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet('help', 'start', 'status', 'snapshot', 'focus', 'click', 'type', 'key', 'wait', 'stop')]
    [string]$Action = 'help',
    [string]$Name,
    [string]$AutomationId,
    [string]$Text,
    [string]$Key,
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
        'Actions: start, status, snapshot, focus, click, type, key, wait, stop',
        'Selectors: -Name <exact accessible name> or -AutomationId <id>',
        'Examples:',
        '  .\scripts\ui-check.ps1 start',
        '  .\scripts\ui-check.ps1 snapshot',
        '  .\scripts\ui-check.ps1 click -Name "<button name from snapshot>"',
        '  .\scripts\ui-check.ps1 type -Name "<editable control name>" -Text "example" -Commit',
        '  .\scripts\ui-check.ps1 key -Key "s"',
        '  .\scripts\ui-check.ps1 wait -Name "<visible text>" -TimeoutSeconds 10',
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
                    $items += [PSCustomObject]@{
                        type = $current.ControlType.ProgrammaticName
                        name = $current.Name
                        automationId = $current.AutomationId
                        className = $current.ClassName
                        enabled = $current.IsEnabled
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
            $element.SetFocus()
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
                        throw 'The selected UI element does not expose Invoke, SelectionItem, or Toggle.'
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
            $pattern = $element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
            if ($pattern.Current.IsReadOnly) { throw 'The selected UI element is read-only.' }
            $pattern.SetValue($Text)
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
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
