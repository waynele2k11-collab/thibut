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
  // Added by the founder on 16 December 2026: new-home blessings, couplets and one original verse.
  {
    id: "tan-gia-dai-cat",
    occasion: "New Home Blessing",
    vi: ["Tân Gia Đại Cát"],
    en: "Great fortune in your new home.",
  },
  {
    id: "tan-gia-hung-thinh",
    occasion: "New Home Blessing",
    vi: ["Tân Gia Hưng Thịnh"],
    en: "Prosperity in your new home.",
  },
  {
    id: "an-cu-lac-nghiep",
    occasion: "New Home Blessing",
    vi: ["An Cư Lạc Nghiệp"],
    en: "A peaceful home and a flourishing career.",
  },
  {
    id: "gia-dao-binh-an",
    occasion: "New Home Blessing",
    vi: ["Gia Đạo Bình An"],
    en: "Peace throughout the household.",
  },
  {
    id: "phuc-loc-man-duong",
    occasion: "New Home Blessing",
    vi: ["Phúc Lộc Mãn Đường"],
    en: "A home filled with blessings and prosperity.",
  },
  {
    id: "gia-hoa-van-hung",
    occasion: "New Home Blessing",
    vi: ["Gia Hòa Vạn Hưng"],
    en: "Family harmony brings prosperity.",
  },
  {
    id: "phu-quy-cat-tuong",
    occasion: "New Home Blessing",
    vi: ["Phú Quý Cát Tường"],
    en: "Wealth and good fortune.",
  },
  {
    id: "phuc-man-gia-dinh",
    occasion: "New Home Blessing",
    vi: ["Phúc Mãn Gia Đình"],
    en: "A family filled with blessings.",
  },
  {
    id: "couplet-dai-cat-vinh-hoa",
    occasion: "New Home Couplet",
    vi: ["Tân Gia Đại Cát", "Phú Quý Vinh Hoa"],
    en: "Great fortune in your new home, with wealth and honour to follow.",
  },
  {
    id: "couplet-don-loc-don-tai",
    occasion: "New Home Couplet",
    vi: ["Nhà Mới Đón Lộc", "Cửa Mới Đón Tài"],
    en: "A new home welcomes blessings; a new door welcomes prosperity.",
  },
  {
    id: "couplet-an-cu-hanh-thong",
    occasion: "New Home Couplet",
    vi: ["An Cư Lạc Nghiệp", "Vạn Sự Hanh Thông"],
    en: "A peaceful home, a flourishing career, and every path made smooth.",
  },
  {
    id: "couplet-nha-la-noi-de-ve",
    occasion: "Home & Family",
    vi: ["Nhà Là Nơi Để Về", "Yêu Thương Là Mãi Mãi"],
    en: "Home is where we return; love is what lasts.",
  },
  {
    id: "verse-nang-binh-minh",
    occasion: "New Home Verse",
    vi: ["Nhà mới đón nắng bình minh", "Phúc tài hội tụ, gia đình an vui."],
    en: "A new home greets the morning sun; blessings gather, and the family lives in joy.",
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
