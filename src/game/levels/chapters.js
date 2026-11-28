/**
 * SOLARIS Campaign Chapter Definitions (SSOT).
 * Consumed by Star Map chapter tabs, level validation, and dynamic chapter audio routing.
 */

export const CHAPTERS = [
  { id: 1, roman: 'I', shortName: '内太阳系', name: '内太阳系启航', en: 'INNER SYSTEM LAUNCH', range: [1, 4], atmosphere: 'chapter1' },
  { id: 2, roman: 'II', shortName: '气态巨星', name: '气态巨星航道', en: 'GAS GIANT CORRIDOR', range: [5, 8], atmosphere: 'chapter2' },
  { id: 3, roman: 'III', shortName: '深空终章', name: '深空冰原终章', en: 'DEEP FRONTIER FINALE', range: [9, 12], atmosphere: 'chapter3' },
];

export const CHAPTERS_BY_ID = new Map(CHAPTERS.map((chapter) => [chapter.id, chapter]));
