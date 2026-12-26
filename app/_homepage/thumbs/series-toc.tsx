const COLUMNS = [
  { tint: "#f7e7d8", fill: "#ff6a0d", rows: [34, 40, 30, 36] },
  { tint: "#e3eef4", fill: "#1e87ff", rows: [38, 28, 42, 34, 36] },
  { tint: "#e3f0e7", fill: "#13c170", rows: [32, 42, 36, 26] },
];

export function SeriesTocThumb() {
  return (
    <div className="flex h-full w-full items-center justify-center gap-2.5" style={{ background: "#fbf8f3" }}>
      {COLUMNS.map((column) => (
        <div
          key={column.tint}
          className="flex h-28 w-[68px] flex-col gap-2 rounded-lg p-2"
          style={{ background: column.tint }}
        >
          <div className="flex items-center gap-1.5 pb-0.5">
            <div className="h-3 w-3.5 rounded-full" style={{ background: column.fill }} />
            <div className="h-1.5 w-6 rounded-full" style={{ background: "#3a332b" }} />
          </div>
          {column.rows.map((width, i) => (
            <div key={i} className="h-1 rounded-full" style={{ width, background: "rgba(31,28,23,0.28)" }} />
          ))}
        </div>
      ))}
    </div>
  );
}
