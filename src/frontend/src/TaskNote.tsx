import { getHttpUrl, openExternalUrl } from "./externalUrl";

type TaskNoteProps = {
  note: string;
  variant?: "cell" | "preview";
};

export function TaskNote({ note, variant = "cell" }: TaskNoteProps) {
  const firstLine = note.split(/\r\n|\r|\n/, 1)[0].trim();
  const url = getHttpUrl(firstLine);
  const className = `task-note task-note--${variant}`;

  return <span className={className} title={note}>
    {url
      ? <a href={url} onClick={(event) => openExternalUrl(event, url)}>{firstLine}</a>
      : firstLine}
  </span>;
}
