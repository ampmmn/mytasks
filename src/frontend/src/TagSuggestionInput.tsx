import { useEffect, useId, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent, type RefObject, type SyntheticEvent } from "react";
import { applyTagSuggestion, getTagSuggestionMatch } from "./tagSuggestion";

type TagSuggestionInputProps = {
  id: string;
  value: string;
  tags: string[];
  onChange: (value: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  readOnly?: boolean;
  placeholder?: string;
};

export function TagSuggestionInput({ id, value, tags, onChange, inputRef, readOnly = false, placeholder }: TagSuggestionInputProps) {
  const internalRef = useRef<HTMLInputElement>(null);
  const targetRef = inputRef ?? internalRef;
  const listboxId = useId();
  const [caret, setCaret] = useState(value.length);
  const [isFocused, setIsFocused] = useState(false);
  const [isComposing, setIsComposing] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [pendingCaret, setPendingCaret] = useState<number | null>(null);

  const effectiveCaret = Math.max(0, Math.min(caret, value.length));
  const match = getTagSuggestionMatch(value, effectiveCaret, tags);
  const suggestions = match.suggestions;
  const isOpen = isFocused && !readOnly && !isComposing && !isDismissed && suggestions.length > 0;
  const activeIndex = isOpen ? Math.min(highlightedIndex, suggestions.length - 1) : -1;

  useEffect(() => {
    if (pendingCaret === null) return;
    const input = targetRef.current;
    if (input) {
      input.focus();
      input.setSelectionRange(pendingCaret, pendingCaret);
    }
    setPendingCaret(null);
  }, [pendingCaret, targetRef, value]);

  const syncCaret = (input: HTMLInputElement) => {
    setCaret(input.selectionStart ?? input.value.length);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextValue = event.target.value;
    setCaret(event.target.selectionStart ?? nextValue.length);
    setHighlightedIndex(0);
    setIsDismissed(false);
    onChange(nextValue);
  };

  const handleSelect = (event: SyntheticEvent<HTMLInputElement>) => {
    syncCaret(event.currentTarget);
  };

  const handleFocus = (event: FocusEvent<HTMLInputElement>) => {
    setIsFocused(true);
    setIsDismissed(false);
    syncCaret(event.currentTarget);
  };

  const handleBlur = () => {
    setIsFocused(false);
  };

  const complete = (index: number) => {
    const tagName = suggestions[index];
    if (tagName === undefined) return;
    const result = applyTagSuggestion(value, match.tokenStart, match.tokenEnd, tagName);
    setCaret(result.caret);
    setPendingCaret(result.caret);
    setHighlightedIndex(0);
    setIsDismissed(true);
    onChange(result.value);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (!isOpen) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex(((activeIndex < 0 ? 0 : activeIndex) + 1) % suggestions.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex(((activeIndex < 0 ? 0 : activeIndex) - 1 + suggestions.length) % suggestions.length);
      return;
    }
    if (event.key === "Enter") {
      if (activeIndex < 0) return;
      event.preventDefault();
      event.stopPropagation();
      complete(activeIndex);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setIsDismissed(true);
    }
  };

  return <div className="tag-suggestion-input">
    <input
      ref={targetRef}
      id={id}
      type="text"
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={isOpen}
      aria-controls={isOpen ? listboxId : undefined}
      aria-activedescendant={isOpen && activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined}
      readOnly={readOnly}
      value={value}
      placeholder={placeholder}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      onSelect={handleSelect}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onCompositionStart={() => setIsComposing(true)}
      onCompositionEnd={(event) => {
        setIsComposing(false);
        syncCaret(event.currentTarget);
      }}
    />
    {isOpen && <ul className="tag-suggestion-list" id={listboxId} role="listbox" aria-label="タグ候補">
      {suggestions.map((tag, index) => <li
        key={tag}
        id={`${listboxId}-option-${index}`}
        role="option"
        aria-selected={index === activeIndex}
        className={`tag-suggestion-option${index === activeIndex ? " is-active" : ""}`}
        onMouseDown={(event) => {
          event.preventDefault();
          complete(index);
        }}
        onMouseEnter={() => setHighlightedIndex(index)}
      ><span className="tag-suggestion-mark">#</span>{tag}</li>)}
    </ul>}
  </div>;
}
