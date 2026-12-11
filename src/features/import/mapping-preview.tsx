import type { FieldInfo, PreviewRow } from "@/domain/import/column-mapping";
import type { DateFormat } from "@/domain/import/statement-cells";

/**
 * The mapping step's preview (#263, ADR-0108): the first rows under the header as the
 * chosen columns would read them, with a date that isn't in the chosen format flagged.
 */
export function MappingPreview({
  preview,
  fields,
  dateFormat,
}: {
  preview: PreviewRow[];
  fields: FieldInfo[];
  dateFormat?: DateFormat;
}) {
  const shown = new Set(preview[0]?.cells.map((c) => c.field));
  const heads = fields.filter((f) => shown.has(f.field));
  if (heads.length === 0) return null;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <caption className="text-left font-medium">
          First {preview.length === 1 ? "row" : `${preview.length} rows`} as
          read
        </caption>
        <thead>
          <tr>
            {heads.map((f) => (
              <th key={f.field} scope="col" className="px-2 py-1 font-medium">
                {f.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {preview.map(({ row, cells }) => (
            <tr
              key={row}
              className="border-t border-neutral-200 dark:border-neutral-800"
            >
              {cells.map((cell) => (
                <td key={cell.field} className="px-2 py-1 align-top">
                  {cell.text || "—"}
                  {cell.date === null && cell.text && (
                    <span className="block text-amber-800 dark:text-amber-200">
                      Not {dateFormat ?? "a date yet"}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
