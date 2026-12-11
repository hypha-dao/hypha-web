import type { Deal, ProbabilityMatrix } from '@hypha-platform/core/client';
import {
  effectiveSuccessRate,
  unpackDealNote,
} from '@hypha-platform/core/client';

/** Excel rejects a cell longer than this. */
export const XLSX_CELL_TEXT_MAX = 32767;

export function splitXlsxText(text: string): string[] {
  if (text.length <= XLSX_CELL_TEXT_MAX) return [text];
  const parts: string[] = [];
  let index = 0;
  while (index < text.length) {
    let end = Math.min(index + XLSX_CELL_TEXT_MAX, text.length);
    const boundary = text.charCodeAt(end - 1);
    // Keep a surrogate pair in the next cell instead of cutting the emoji.
    if (
      end < text.length &&
      end - 1 > index &&
      boundary >= 0xd800 &&
      boundary <= 0xdbff
    ) {
      end -= 1;
    }
    parts.push(text.slice(index, end));
    index = end;
  }
  return parts;
}

function exportedNotes(stored: string | null): string {
  const note = unpackDealNote(stored);
  const lines = [
    ...note.images.map((file) => `${file.name} (${file.url})`),
    ...note.documents.map((file) => `${file.name} (${file.url})`),
    ...(note.videoUrl ? [note.videoUrl] : []),
  ];
  if (lines.length === 0) return note.markdown;
  const files = lines.join('\n');
  return note.markdown ? `${note.markdown}\n\n${files}` : files;
}

export async function exportDealsToXlsx(
  deals: Deal[],
  filenamePrefix = 'deals',
  probabilities?: ProbabilityMatrix,
) {
  // xlsx is heavy — load it only when an export is actually triggered.
  const XLSX = await import('xlsx');
  const noteParts = deals.map((deal) =>
    splitXlsxText(exportedNotes(deal.notes)),
  );
  const noteColumns = Math.max(1, ...noteParts.map((parts) => parts.length));
  const rows = deals.map((d, index) => {
    const row: Record<string, string | number> = {
      Title: d.title,
      Swimlane: d.pipelineSwimlane,
      Status: d.pipelineStatus,
      Value: d.value,
      SuccessRatePct: effectiveSuccessRate(d, probabilities),
      WeightedValue:
        Math.round(d.value * effectiveSuccessRate(d, probabilities)) / 100,
      Currency: d.currency,
      Country: d.country ?? '',
      Region: d.region,
      Priority: d.priority,
      DealStatus: d.status,
      NextAction: d.nextAction ?? '',
      NextActionDate: d.nextActionDate ?? '',
      Deadline: d.submissionDeadline ?? '',
      OwnerId: d.ownerId,
      Tags: d.tags.join(', '),
      Notes: noteParts[index]?.[0] ?? '',
    };
    for (let column = 1; column < noteColumns; column += 1) {
      row[`Notes ${column + 1}`] = noteParts[index]?.[column] ?? '';
    }
    return row;
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Deals');
  const date = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `${filenamePrefix}-${date}.xlsx`);
}
