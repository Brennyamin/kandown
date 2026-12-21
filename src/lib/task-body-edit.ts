/**
 * @file Task body edits for agents
 * @description Pure text operations the MCP server applies to a task body:
 * appending a dated entry to the task's report and replacing exact text
 * snippets. They run when an agent calls `add_report` or `update_task` over
 * MCP, and never touch anything outside the part they are asked to change.
 *
 * 📖 Reports go into the `report:` frontmatter field, which the browser shows
 * as the "Report" area. The original `add_report` wrote a `## Report` heading
 * into the description instead (and replaced everything after it, so a
 * second report erased the subtasks). Existing `## Report` text in a
 * description is left alone (user decision, t91).
 *
 * @functions
 *  → appendReportField: add a dated entry to the `report:` field
 *  → applyTextEdits: replace exact snippets, each of which must occur once
 *
 * @exports appendReportField, applyTextEdits, TextEdit
 * @see src/cli/lib/mcp.ts
 */

/** 📖 One exact replacement requested by an agent. */
export interface TextEdit {
  old_text: string;
  new_text: string;
}

/**
 * 📖 New value of the `report:` frontmatter field: the earlier reports, then
 * the new one under a bold date line. The browser shows this field as the
 * task's "Report" area (TaskWorkspace / Drawer), so agent reports land there
 * and not in the description.
 */
export function appendReportField(current: unknown, report: string, date: string): string {
  const entry = `**${date}**\n\n${report.replace(/\r\n?/g, '\n').trim()}`;
  const earlier = typeof current === 'string' ? current.replace(/\r\n?/g, '\n').trim() : '';
  return earlier ? `${earlier}\n\n${entry}` : entry;
}

/**
 * 📖 Applies the edits in order. Every `old_text` must occur exactly once in
 * the text as it stands when its edit is applied; otherwise nothing is
 * changed and the error names the edit, so an agent can retry with more
 * context instead of hitting the wrong spot.
 */
export function applyTextEdits(body: string, edits: TextEdit[]): string {
  let text = body ?? '';
  edits.forEach((edit, index) => {
    const oldText = typeof edit?.old_text === 'string' ? edit.old_text : '';
    const newText = typeof edit?.new_text === 'string' ? edit.new_text : '';
    if (!oldText) throw new Error(`Edit ${index + 1}: old_text is empty`);
    const first = text.indexOf(oldText);
    if (first === -1) throw new Error(`Edit ${index + 1}: old_text not found`);
    if (text.indexOf(oldText, first + 1) !== -1) {
      throw new Error(`Edit ${index + 1}: old_text occurs more than once, add surrounding text`);
    }
    text = text.slice(0, first) + newText + text.slice(first + oldText.length);
  });
  return text;
}
