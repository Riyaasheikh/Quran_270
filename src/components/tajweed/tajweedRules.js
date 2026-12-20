/**
 * Tajweed rule guide content.
 * Counts are in harakat ("counts"): one count is about the time of a short vowel,
 * roughly one relaxed beat. Lengths follow the Hafs 'an 'Asim recitation.
 */

export const LEGEND_GROUPS = [
  {
    id: "madd",
    label: "Madd (prolongation)",
    dot: "tj-c-madd-normal",
    classes: ["madda_normal", "madda_permissible", "madda_necessary", "madda_obligatory"],
  },
  { id: "ghunnah", label: "Ghunnah", dot: "tj-c-ghunnah", classes: ["ghunnah"] },
  { id: "qalqalah", label: "Qalqalah", dot: "tj-c-qalqalah", classes: ["qalqalah"] },
  { id: "ikhfa", label: "Ikhfa", dot: "tj-c-ikhfa", classes: ["ikhfa", "ikhfa_shafawi"] },
  { id: "iqlab", label: "Iqlab", dot: "tj-c-iqlab", classes: ["iqlab"] },
  {
    id: "idgham",
    label: "Idgham",
    dot: "tj-c-idgham",
    classes: [
      "idgham_ghunnah",
      "idgham_wo_ghunnah",
      "idgham_shafawi",
      "idgham_mutajanisayn",
      "idgham_mutaqaribayn",
    ],
  },
  {
    id: "silent",
    label: "Silent letter",
    dot: "tj-c-silent",
    classes: ["ham_wasl", "laam_shamsiyah", "slnt"],
  },
  { id: "makhraj", label: "Makhraj (articulation)", dot: "tj-c-makhraj", classes: [] },
];

export const groupOfClass = (cls) => LEGEND_GROUPS.find((g) => g.classes.includes(cls))?.id || null;

export const GUIDE = {
  madd: {
    title: "Madd (Prolongation)",
    arabic: "المد",
    intro:
      "Madd means stretching a long vowel: an alif after a fatha, a waw after a damma, or a ya after a kasra. How long you hold it depends on the type of madd.",
    types: [
      {
        name: "Madd Asli (natural)",
        arabic: "المد الطبيعي",
        classes: ["madda_normal"],
        counts: "2 counts",
        when: "A madd letter that is not followed by a hamza or a sukun.",
        how: [
          "Say the long vowel steadily for exactly 2 counts.",
          "Do not shorten it into a short vowel, and do not stretch it longer.",
          "Keep the volume and tone even from start to finish.",
        ],
        example: { ar: "قَالَ", note: "The alif after qaf is held for 2 counts." },
      },
      {
        name: "Madd Muttasil (connected, obligatory)",
        arabic: "المد المتصل",
        classes: ["madda_obligatory"],
        counts: "4 or 5 counts",
        when: "A madd letter followed by a hamza in the same word.",
        how: [
          "Hold the long vowel for 4 or 5 counts, which is longer than natural madd.",
          "Choose one length (4 or 5) and use it for every Muttasil in your recitation.",
          "Stay relaxed and keep the sound steady. Do not wobble.",
        ],
        example: { ar: "جَآءَ", note: "The alif is followed by hamza in the same word, so it is held 4 or 5 counts." },
      },
      {
        name: "Madd Munfasil / Arid (permissible)",
        arabic: "المد المنفصل والعارض",
        classes: ["madda_permissible"],
        counts: "2, 4 or 5 counts (Munfasil); 2, 4 or 6 counts (Arid)",
        when:
          "Munfasil: the madd letter ends one word and the next word starts with a hamza. Arid: a madd letter followed by a letter that only becomes sukun because you stop.",
        how: [
          "Choose one length from the allowed options and stay consistent.",
          "For Arid, this applies only when you stop on the word. If you continue reading, it becomes a natural 2-count madd.",
          "Do not mix lengths within the same recitation sitting.",
        ],
        example: { ar: "بِمَآ أُنزِلَ", note: "Munfasil: the alif ends one word, and the next word begins with hamza." },
      },
      {
        name: "Madd Lazim (necessary)",
        arabic: "المد اللازم",
        classes: ["madda_necessary"],
        counts: "6 counts",
        when: "A madd letter followed by a letter with a permanent sukun or shaddah in the same word.",
        how: [
          "Hold the long vowel for a full 6 counts.",
          "Keep it steady, then close cleanly into the shaddah or sukun.",
          "This is the longest madd, so take a breath before it if needed.",
        ],
        example: { ar: "ٱلضَّآلِّينَ", note: "The alif is followed by a shaddah (the doubled lam), so it is held 6 counts." },
      },
    ],
    tips: [
      "Count with a steady beat (tap a finger). Two counts is one natural beat pair.",
      "Pick one length for each madd type and keep it the same throughout.",
    ],
    mistakes: [
      "Making every madd the same length.",
      "Shortening natural madd when you speed up.",
      "Letting the vowel wobble or change quality while holding it.",
    ],
  },

  ghunnah: {
    title: "Ghunnah (Nasalization)",
    arabic: "الغنة",
    intro:
      "Ghunnah is a nasal sound that comes from the nose passage. It is always present on a noon or meem with shaddah, and it also appears in ikhfa, iqlab and some idgham.",
    types: [
      {
        name: "Ghunnah on Noon / Meem with shaddah",
        arabic: "نّ  مّ",
        classes: ["ghunnah"],
        counts: "2 counts",
        when: "A noon (ن) or meem (م) that has a shaddah.",
        how: [
          "Pronounce the noon or meem with its shaddah (doubled).",
          "Let the sound resonate through your nose for 2 counts.",
          "Check yourself: if you pinch your nose, the sound should change or stop.",
          "Then move on smoothly to the next letter.",
        ],
        example: { ar: "إِنَّ", note: "Hold the nasal sound on the doubled noon for 2 counts." },
      },
    ],
    tips: ["Keep the ghunnah steady and not too loud. It is a hum, not a push of air."],
    mistakes: [
      "Skipping the nasal sound completely.",
      "Holding it much longer than 2 counts.",
      "Making it a clear 'n' from the tongue only, without nasal resonance.",
    ],
  },

  qalqalah: {
    title: "Qalqalah (Echo / Bounce)",
    arabic: "القلقلة",
    intro:
      "Qalqalah is a small echo or bounce that happens on five letters when they have a sukun: ق ط ب ج د (remember them as 'قطب جد').",
    types: [
      {
        name: "Qalqalah",
        arabic: "القلقلة",
        classes: ["qalqalah"],
        counts: "A very short bounce",
        when: "One of ق ط ب ج د has a sukun, or you stop on it.",
        how: [
          "Close the sound of the letter fully.",
          "Release it with a light, quick bounce (an echo), without adding a vowel.",
          "In the middle of a word the bounce is lighter. When you stop on the letter, make it a bit stronger.",
          "Do not add 'a', 'u' or 'i' after the letter. It should only be an echo.",
        ],
        example: { ar: "أَحَدٌ", note: "When you stop on the dal, release it with a clear echo." },
      },
    ],
    tips: ["Think of a ball that drops and bounces once, lightly."],
    mistakes: [
      "No echo at all (the letter is swallowed).",
      "Adding a vowel sound after the letter.",
      "Bouncing too many times, or for too long.",
    ],
  },

  ikhfa: {
    title: "Ikhfa (Hiding)",
    arabic: "الإخفاء",
    intro:
      "Ikhfa means hiding. The noon sound is blended away, leaving only a nasal ghunnah, and the tongue gets ready for the next letter.",
    types: [
      {
        name: "Ikhfa Haqiqi (noon sakinah / tanween)",
        arabic: "الإخفاء الحقيقي",
        classes: ["ikhfa"],
        counts: "2 counts of ghunnah",
        when:
          "Noon sakinah or tanween followed by one of 15 letters: ت ث ج د ذ ز س ش ص ض ط ظ ف ق ك.",
        how: [
          "Do not pronounce the noon clearly. Your tongue must not touch the roof of your mouth.",
          "Prepare your tongue for the position of the next letter.",
          "Let a ghunnah of 2 counts resonate through your nose, then pronounce the next letter.",
        ],
        example: { ar: "أَنتُمْ", note: "The noon is hidden before ta, leaving a 2-count nasal sound." },
      },
      {
        name: "Ikhfa Shafawi (lip hiding)",
        arabic: "الإخفاء الشفوي",
        classes: ["ikhfa_shafawi"],
        counts: "2 counts of ghunnah",
        when: "Meem sakinah followed by ba (ب).",
        how: [
          "Close your lips very lightly (they barely touch) instead of pressing them.",
          "Hold a nasal ghunnah for 2 counts.",
          "Then pronounce the ba clearly.",
        ],
        example: { ar: "تَرْمِيهِم بِحِجَارَةٍ", note: "The meem is hidden with lightly closed lips before ba." },
      },
    ],
    tips: ["The more you press your tongue or lips, the less it is 'hidden'. Keep contact light."],
    mistakes: ["Pronouncing a clear noon or meem.", "Skipping the ghunnah.", "Pressing the lips together hard."],
  },

  iqlab: {
    title: "Iqlab (Conversion)",
    arabic: "الإقلاب",
    intro: "Iqlab means turning one sound into another: the noon sound becomes a hidden meem before the letter ba.",
    types: [
      {
        name: "Iqlab",
        arabic: "الإقلاب",
        classes: ["iqlab"],
        counts: "2 counts of ghunnah",
        when: "Noon sakinah or tanween followed by ba (ب).",
        how: [
          "Replace the noon sound with a meem sound.",
          "Close your lips lightly and hold a ghunnah for 2 counts.",
          "Then release into the ba.",
        ],
        example: { ar: "مِنۢ بَعْدِ", note: "The noon turns into a hidden meem before ba." },
      },
    ],
    tips: ["Say it as if the word were written with a meem: 'mim-ba'ad'."],
    mistakes: ["Pronouncing a clear noon.", "Pressing the lips together hard.", "Skipping the ghunnah."],
  },

  idgham: {
    title: "Idgham (Merging)",
    arabic: "الإدغام",
    intro: "Idgham means merging one letter into the next so they sound like a single, doubled letter.",
    types: [
      {
        name: "Idgham with Ghunnah",
        arabic: "إدغام بغنة",
        classes: ["idgham_ghunnah"],
        counts: "2 counts of ghunnah",
        when: "Noon sakinah or tanween followed by ي ن م و (remember 'يَنْمُو'), across two words.",
        how: [
          "Do not pronounce the noon separately.",
          "Merge it into the next letter and double that letter.",
          "Keep a nasal ghunnah for 2 counts while merging.",
        ],
        example: { ar: "مَن يَقُولُ", note: "The noon merges into ya, with ghunnah." },
      },
      {
        name: "Idgham without Ghunnah",
        arabic: "إدغام بغير غنة",
        classes: ["idgham_wo_ghunnah"],
        counts: "No ghunnah",
        when: "Noon sakinah or tanween followed by ل or ر.",
        how: [
          "Merge the noon completely into the lam or ra, and double it.",
          "Do not add any nasal sound.",
        ],
        example: { ar: "مِن رَّبِّهِمْ", note: "The noon merges into ra with no nasal sound." },
      },
      {
        name: "Idgham Shafawi (lip merging)",
        arabic: "إدغام شفوي",
        classes: ["idgham_shafawi"],
        counts: "2 counts of ghunnah",
        when: "Meem sakinah followed by another meem.",
        how: ["Merge the two meems into one doubled meem.", "Hold the ghunnah for 2 counts."],
        example: { ar: "لَهُم مَّا", note: "The two meems merge into one doubled meem." },
      },
      {
        name: "Idgham Mutajanisayn",
        arabic: "إدغام المتجانسين",
        classes: ["idgham_mutajanisayn"],
        counts: "Merge, no ghunnah",
        when: "Two letters with the same articulation point, where the first has a sukun (for example د into ت).",
        how: ["Merge the first letter into the second and double the second."],
        example: { ar: "قَد تَّبَيَّنَ", note: "The dal merges into ta, since both come from the same point." },
      },
      {
        name: "Idgham Mutaqaribayn",
        arabic: "إدغام المتقاربين",
        classes: ["idgham_mutaqaribayn"],
        counts: "Merge, no ghunnah",
        when: "Two letters with articulation points that are close together (for example ق into ك).",
        how: ["Merge the first letter into the second and double the second."],
        example: { ar: "نَخْلُقكُّم", note: "The qaf merges into kaf, since their points are close." },
      },
    ],
    tips: ["Idgham has no gap: you should hear one doubled letter, not two separate ones."],
    mistakes: ["Pronouncing the first letter clearly.", "Adding ghunnah where there is none.", "Leaving a pause between the letters."],
  },

  silent: {
    title: "Silent Letters",
    arabic: "الحروف الساكنة",
    intro: "Some letters are written but not pronounced. They are shown in grey.",
    types: [
      {
        name: "Hamzat al-Wasl",
        arabic: "همزة الوصل",
        classes: ["ham_wasl"],
        counts: "Not pronounced when connecting",
        when: "The alif at the start of a word such as ٱلْ or ٱبْن.",
        how: [
          "When you start reading from that word, pronounce it with a short vowel.",
          "When you connect it to the previous word, skip it completely.",
        ],
        example: { ar: "بِسْمِ ٱللَّهِ", note: "The alif of 'Allah' is skipped when read after 'bismi'." },
      },
      {
        name: "Laam Shamsiyah (sun letter)",
        arabic: "اللام الشمسية",
        classes: ["laam_shamsiyah"],
        counts: "The lam is silent",
        when: "The lam of 'al' before a sun letter.",
        how: ["Do not pronounce the lam.", "Double the next letter, which carries a shaddah."],
        example: { ar: "ٱلشَّمْسُ", note: "Say 'ash-shams', not 'al-shams'." },
      },
      {
        name: "Silent letter",
        arabic: "حرف لا يُنطق",
        classes: ["slnt"],
        counts: "Not pronounced",
        when: "A letter that appears in the text but is not pronounced.",
        how: ["Skip the letter and keep the sound flowing."],
        example: { ar: "أُو۟لَـٰٓئِكَ", note: "The waw is written but not pronounced." },
      },
    ],
    tips: ["Grey letters are skipped when you read."],
    mistakes: ["Pronouncing the lam of a sun letter.", "Pronouncing the hamzat al-wasl while connecting."],
  },

  makhraj: {
    title: "Makhraj (Articulation Points)",
    arabic: "المخارج",
    intro:
      "Makhraj is the place in your mouth or throat where a letter is produced. Many mistakes come from mixing up letters whose points are close.",
    types: [
      {
        name: "The five regions",
        arabic: "المخارج الخمسة",
        classes: [],
        counts: "",
        when: "",
        how: [
          "Jawf (mouth cavity): the long vowels ا و ي.",
          "Halq (throat): ء ه (deepest), ع ح (middle), غ خ (top).",
          "Lisan (tongue): the largest group, from the back of the tongue to the tip.",
          "Shafatan (lips): ف و ب م.",
          "Khayshum (nasal passage): the ghunnah.",
        ],
        example: null,
      },
      {
        name: "Letters that are often mixed up",
        arabic: "حروف متقاربة",
        classes: [],
        counts: "",
        when: "",
        how: [
          "ص vs س: Saad is heavy (back of the tongue raised), Seen is light.",
          "ض vs د: Daad uses the side of the tongue on the upper molars, Dal uses the tongue tip.",
          "ط vs ت: Taa (ط) is heavy with a strong release, Ta (ت) is light.",
          "ظ vs ز / ذ: Dhaa (ظ) and Dhal (ذ) put the tongue tip at the tips of the upper teeth. Zay (ز) does not.",
          "ث vs س: Thaa (ث) has the tongue tip against the upper teeth, Seen keeps it behind.",
          "ق vs ك: Qaf is deep and heavy, Kaf is further forward and light.",
          "ح vs ه: Haa (ح) is from the middle of the throat with friction, Haa (ه) is from the deepest part, just a breath.",
          "خ vs ه: Khaa (خ) has friction at the top of the throat, Haa (ه) does not.",
          "ع: Ayn comes from the middle of the throat. Do not turn it into alif or hamza.",
        ],
        example: null,
      },
    ],
    tips: [
      "Practise each pair slowly in front of a mirror, then in short words.",
      "Listen to the reciter and repeat only the single letter before the whole word.",
    ],
    mistakes: ["Making heavy letters light, or light letters heavy.", "Blending throat letters together."],
  },
};

/** Human-readable name for a rule class, e.g. "madda_normal" -> "Madd Asli (natural)". */
export const labelOfClass = (cls) => {
  for (const group of Object.values(GUIDE)) {
    const t = group.types.find((x) => x.classes.includes(cls));
    if (t) return t.name;
  }
  return cls.replace(/_/g, " ");
};