export type LabelChange = {
  add?: string[];
  remove?: string[];
  trash?: boolean;
};
export type MailAction = LabelChange & { ids: string[] };

export function planChange(
  rows: { id: string; labels: string[] }[],
  change: LabelChange,
) {
  const isTrash = change.trash !== undefined;
  const adding = isTrash ? change.trash : !!change.add;
  const label = isTrash ? "TRASH" : (change.add || change.remove)?.[0];
  if (
    !label ||
    (!isTrash && (change.add?.length || 0) + (change.remove?.length || 0) !== 1)
  )
    throw Error("Change one label at a time.");
  const ids = rows
    .filter((row) => row.labels.includes(label) !== adding)
    .map((row) => row.id);
  if (ids.length > 10) throw Error("Select up to ten messages.");
  if (!ids.length)
    throw Error("The selected messages already match this change.");
  const inverse: MailAction = isTrash
    ? { ids, trash: !adding }
    : adding
      ? { ids, remove: [label] }
      : { ids, add: [label] };
  return { forward: { ids, ...change }, inverse };
}
