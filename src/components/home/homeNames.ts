export const homeNames = [
  'MrBrodinha',
  'Broda',
  'Broca',
  'Brodinha',
  'Brosa',
  'Brisa',
  'Paheco',
  'Pacheics',
  'Borda',
  'Bordinha',
  'Pachinco',
  'Pacheico',
  'Broder',
  'Pachequinho',
  'Maior Alcoolico de Meãs',
  'Patcheco',
  'PACHECO POWEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEER',
  'Fronteira',
  'Fronteirinha',
  'Roda',
  'Border',
  'Brodam',
  'Emanuel',
  'Brodato',
  'Brodle',
  'Brodie',
  "Barba",
  "MrBarba",
  "MrBarbicha",
  "SrPacheco"
];

const storageKey = 'mrbrodinha:home-name';
let previousName: string | null = null;

export function chooseHomeName(random = Math.random): string {
  if (!previousName) {
    try { previousName = sessionStorage.getItem(storageKey); } catch { /* Storage is optional. */ }
  }
  const choices = homeNames.filter(name => name !== previousName);
  const name = choices[Math.floor(random() * choices.length)];
  previousName = name;
  try { sessionStorage.setItem(storageKey, name); } catch { /* In-memory repeat prevention still works. */ }
  return name;
}
