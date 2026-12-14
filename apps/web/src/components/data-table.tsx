import React from "react";

interface DataTableProps {
  cols: string[];
  rows: Array<Array<string | number>>;
  className?: string;
}

export function DataTable({ cols, rows, className }: DataTableProps) {
  return (
    <div className="scroll">
      <table className={className}>
        <thead>
          <tr>
            {cols.map((col, idx) => (
              <th key={`${col}-${idx}`} scope="col">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIdx) => (
            <tr key={rowIdx}>
              {row.map((cell, cellIdx) => (
                <td key={cellIdx}>{String(cell ?? "")}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
