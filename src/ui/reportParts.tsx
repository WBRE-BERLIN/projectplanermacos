import { writeXlsx, type Cell } from '../core/xlsx';
import { saveBytes } from '../files';
import { set } from '../store';

/** Saves rows as an Excel file and says so in the status bar. */
export async function saveXlsx(rows: Cell[][], name: string, widths: number[]) {
  try {
    const r = await saveBytes(writeXlsx(rows, name, widths), name, 'Excel-Arbeitsmappe', 'xlsx');
    if (r) set({ message: `Gespeichert: ${r.name}` });
  } catch (e) {
    set({ message: `Speichern nicht möglich: ${e instanceof Error ? e.message : String(e)}` });
  }
}

/** Footer of a report: its own buttons and "Schließen". */
export const Close = ({ onClose, children }: { onClose: () => void; children?: React.ReactNode }) => (
  <>
    {children}
    <button className="primary" onClick={onClose}>
      Schließen
    </button>
  </>
);
