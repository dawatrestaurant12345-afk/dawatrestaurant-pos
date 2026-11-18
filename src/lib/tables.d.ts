export const TABLE_SECTIONS: { value: 'ac' | 'non_ac'; label: string }[];
export function sectionLabel(section: string | null | undefined): string;
export function tableLabel(n: number | string | null | undefined): string;
export function parseTableNumber(input: unknown): number | null;
