/** LinkedIn's "little text" format treats these as markup; escape them so the post reads as written. */
export function linkedinEscape(s: string) {
  return s.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
}

