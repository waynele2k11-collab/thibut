/**
 * The shared verse list: shown on the Verse Library page and offered on the custom order form.
 * Example selections from Business Requirements v1.0, section 07. Each language has its own
 * culturally appropriate wording; the English line is not a literal translation. The managed,
 * searchable library (review status, attribution, versions) is Milestone 2.
 *
 * Ids are stable: a stored request refers to a verse by id.
 */
export interface LibraryVerse {
  id: string;
  occasion: string;
  vi: readonly string[];
  en: string;
}

export const LIBRARY_VERSES: readonly LibraryVerse[] = [
  {
    id: "wedding-love",
    occasion: "Wedding & Love",
    vi: ["Trăm năm tình nghĩa vẹn toàn,", "Trọn đời chung bước, muôn vàn yêu thương."],
    en: "Two hearts, one journey, a lifetime of love.",
  },
  {
    id: "parents-gratitude",
    occasion: "Parents & Gratitude",
    vi: ["Công cha như núi Thái Sơn,", "Nghĩa mẹ như nước trong nguồn chảy ra."],
    en: "Your love is our greatest inheritance.",
  },
  {
    id: "grand-opening",
    occasion: "Grand Opening",
    vi: ["Khai trương hồng phát, vạn sự hanh thông,", "tài lộc dồi dào, thành công rực rỡ."],
    en: "May this new beginning bring lasting success and prosperity.",
  },
  {
    id: "new-home",
    occasion: "New Home",
    vi: ["An cư lạc nghiệp, gia đạo bình an,", "phúc lộc đầy nhà."],
    en: "New keys. New dreams. A lifetime of beautiful memories.",
  },
  {
    id: "memorial",
    occasion: "Memorial",
    vi: ["Dẫu xa khuất bóng hình hài,", "tình thương còn mãi, chẳng phai tháng ngày."],
    en: "Forever loved, forever missed, forever in our hearts.",
  },
  {
    id: "recognition",
    occasion: "Recognition",
    vi: ["Tôn vinh cống hiến,", "ghi dấu thành công."],
    en: "In recognition of your dedication, excellence, and outstanding achievement.",
  },
];

export function findLibraryVerse(id: unknown): LibraryVerse | null {
  if (typeof id !== "string") return null;
  return LIBRARY_VERSES.find((verse) => verse.id === id) ?? null;
}

export type VerseLanguage = "en" | "vi" | "both";

/** The verse text stored on a request when the customer picks from the library. */
export function libraryVerseText(verse: LibraryVerse, language: VerseLanguage): string {
  const vi = verse.vi.join("\n");
  if (language === "vi") return vi;
  if (language === "en") return verse.en;
  return `${vi}\n${verse.en}`;
}
