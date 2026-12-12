import { createContext, useContext, type ReactNode } from "react";
import type { EstimateHistoryCandidate } from "./estimateHistory";

type EstimateHistoryContextValue = {
  candidates: EstimateHistoryCandidate[];
  onApplyUpdates: (updates: EstimateHistoryCandidate[]) => void;
};

const EstimateHistoryContext = createContext<EstimateHistoryContextValue>({
  candidates: [],
  onApplyUpdates: () => undefined,
});

export function EstimateHistoryProvider({ value, children }: { value: EstimateHistoryContextValue; children: ReactNode }) {
  return <EstimateHistoryContext.Provider value={value}>{children}</EstimateHistoryContext.Provider>;
}

export function useEstimateHistory() {
  return useContext(EstimateHistoryContext);
}
