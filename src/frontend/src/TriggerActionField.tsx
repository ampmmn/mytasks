import type { Ref } from "react";

import { createTriggerActionForType, getTriggerActionType, type TriggerAction, type TriggerActionType } from "./triggerAction";

type TriggerActionFieldProps = {
  value: TriggerAction | null | undefined;
  onChange: (action: TriggerAction | null) => void;
  disabled?: boolean;
  selectRef?: Ref<HTMLSelectElement>;
};

export function TriggerActionField({ value, onChange, disabled = false, selectRef }: TriggerActionFieldProps) {
  const type = getTriggerActionType(value);

  const updateUrl = (url: string) => {
    onChange({ type: "url", url });
  };

  const updateCommand = (command: string) => {
    if (value?.type !== "command") return;
    onChange({ ...value, command });
  };

  const updateArgument = (index: number, argument: string) => {
    if (value?.type !== "command") return;
    onChange({
      ...value,
      arguments: value.arguments.map((current, currentIndex) => (currentIndex === index ? argument : current)),
    });
  };

  const addArgument = () => {
    if (value?.type !== "command") return;
    onChange({ ...value, arguments: [...value.arguments, ""] });
  };

  const removeArgument = (index: number) => {
    if (value?.type !== "command") return;
    onChange({ ...value, arguments: value.arguments.filter((_, currentIndex) => currentIndex !== index) });
  };

  return <fieldset className="trigger-action-field" disabled={disabled}>
    <legend>トリガーアクション</legend>
    <label className="form-field">
      <span>実行内容</span>
      <select
        ref={selectRef}
        value={type}
        onChange={(event) => onChange(createTriggerActionForType(event.target.value as TriggerActionType))}
        aria-label="トリガーアクションの種別"
      >
        <option value="none">なし</option>
        <option value="url">URLを開く</option>
        <option value="command">コマンドラインを実行</option>
      </select>
    </label>
    {type === "url" && value?.type === "url" && <label className="form-field">
      <span>URL</span>
      <input
        value={value.url}
        onChange={(event) => updateUrl(event.target.value)}
        placeholder="https://example.com/..."
        aria-label="トリガーアクションのURL"
      />
    </label>}
    {type === "command" && value?.type === "command" && <>
      <label className="form-field">
        <span>コマンド（絶対パス）</span>
        <input
          value={value.command}
          onChange={(event) => updateCommand(event.target.value)}
          placeholder="C:\Tools\app.exe"
          aria-label="トリガーアクションのコマンド"
        />
      </label>
      <div className="trigger-action-arguments">
        <span className="trigger-action-arguments-label">引数</span>
        {value.arguments.length === 0 && <p className="trigger-action-arguments-empty">引数はありません。</p>}
        {value.arguments.map((argument, index) => <div className="trigger-action-argument-row" key={index}>
          <input
            value={argument}
            onChange={(event) => updateArgument(index, event.target.value)}
            placeholder="--option"
            aria-label={`トリガーアクションの引数 ${index + 1}`}
          />
          <button type="button" onClick={() => removeArgument(index)} aria-label={`トリガーアクションの引数 ${index + 1} を削除`}>×</button>
        </div>)}
        <button type="button" className="trigger-action-add-argument" onClick={addArgument}>引数を追加</button>
      </div>
      <p className="trigger-action-warning">このコマンドはあなたのユーザー権限で実行されます。信頼できるコマンドのみ設定してください。</p>
    </>}
    <p className="trigger-action-hint">タスクの着手・再開時に実行されます。</p>
  </fieldset>;
}
