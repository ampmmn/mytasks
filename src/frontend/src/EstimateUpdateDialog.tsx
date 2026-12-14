import { useState } from "react";
import { estimateSourceKey, type EstimateHistoryCandidate } from "./estimateHistory";
import { useEscapeToClose } from "./useEscapeToClose";
import "./estimateUpdate.css";

export type EstimateUpdateEntry = EstimateHistoryCandidate & {
  label: string;
};

type EstimateUpdateDialogProps = {
  title: string;
  entries: EstimateUpdateEntry[];
  onApply: (entries: EstimateHistoryCandidate[]) => void;
  onClose: () => void;
};

const canUpdate = (entry: EstimateUpdateEntry) => entry.candidateMinutes !== null && entry.candidateMinutes !== entry.estimateMinutes;

export function EstimateUpdateDialog({ title, entries, onApply, onClose }: EstimateUpdateDialogProps) {
  const [selectedKeys, setSelectedKeys] = useState(() => new Set(entries.filter(canUpdate).map((entry) => estimateSourceKey(entry.type, entry.id))));
  useEscapeToClose(onClose);
  const updatableEntries = entries.filter(canUpdate);
  const selectedEntries = updatableEntries.filter((entry) => selectedKeys.has(estimateSourceKey(entry.type, entry.id)));
  const allSelected = updatableEntries.length > 0 && selectedEntries.length === updatableEntries.length;

  const toggleAll = () => setSelectedKeys(allSelected
    ? new Set()
    : new Set(updatableEntries.map((entry) => estimateSourceKey(entry.type, entry.id))));

  const toggleEntry = (entry: EstimateUpdateEntry) => {
    const key = estimateSourceKey(entry.type, entry.id);
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="task-dialog estimate-update-dialog" role="dialog" aria-modal="true" aria-labelledby="estimate-update-title">
      <div className="dialog-heading"><div><span className="dialog-kicker">ESTIMATE FROM HISTORY</span><h2 id="estimate-update-title">{title}</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
      <p className="estimate-update-description">完了したタスクの直近20件の実績をもとに更新候補を表示します。更新には有効実績が10件以上必要です。</p>
      <div className="estimate-update-table-wrap">
        <table className="routine-table estimate-update-table">
          <thead><tr><th><input type="checkbox" aria-label="更新可能な項目をすべて選択" checked={allSelected} disabled={updatableEntries.length === 0} onChange={toggleAll} /></th><th>テンプレート</th><th>現在</th><th>更新後</th><th>実績件数</th></tr></thead>
          <tbody>{entries.map((entry) => {
            const key = estimateSourceKey(entry.type, entry.id);
            const eligible = canUpdate(entry);
            return <tr key={key}>
              <td><input type="checkbox" aria-label={`${entry.label}を更新対象にする`} checked={selectedKeys.has(key)} disabled={!eligible} onChange={() => toggleEntry(entry)} /></td>
              <td>{entry.label}</td>
              <td>{entry.estimateMinutes}分</td>
              <td>{entry.candidateMinutes === null ? <span className="muted-text">—</span> : entry.candidateMinutes === entry.estimateMinutes ? <span className="muted-text">変更なし</span> : `${entry.candidateMinutes}分`}</td>
              <td>{entry.sampleCount}件{entry.candidateMinutes === null && <small className="estimate-update-insufficient">（10件以上必要）</small>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {entries.length === 0 && <p className="estimate-update-empty">更新対象のテンプレートがありません。</p>}
      <div className="dialog-footer"><span className="required-note">{selectedEntries.length}件を更新</span><div><button type="button" className="cancel-button" onClick={onClose}>キャンセル</button><button type="button" className="primary-button" disabled={selectedEntries.length === 0} onClick={() => onApply(selectedEntries)}>選択した見積時間を更新</button></div></div>
    </section>
  </div>;
}
