/**
 * Original mini-lesson banks inspired by situation-based learning ideas
 * (Tiny Lesson / Slang Hang / Word Cam style activities). All text here was
 * authored for Fluency Path — no third-party content or assets.
 */

export interface SituationVocab { word: string; meaningAr: string; example: string }
export interface Situation {
  id: string; titleAr: string; titleEn: string; keywords: string[];
  vocab: SituationVocab[]; phrases: { en: string; ar: string }[];
  grammarAr: string; prompt: string; targetWords: string[];
}

const V = (word: string, meaningAr: string, example: string): SituationVocab => ({ word, meaningAr, example });
const P = (en: string, ar: string) => ({ en, ar });

export const SITUATIONS: Situation[] = [
  { id: "food", titleAr: "طلب أكل في مطعم", titleEn: "Ordering food",
    keywords: ["food", "restaurant", "order", "eat", "أكل", "مطعم", "طلب"],
    vocab: [V("menu", "قائمة الطعام", "Can I see the menu, please?"), V("bill", "الفاتورة", "Could we have the bill?"),
      V("spicy", "حار/سبايسي", "Is this dish spicy?"), V("without", "من غير", "A burger without onions, please."),
      V("recommend", "ينصح بـ", "What do you recommend?")],
    phrases: [P("Could I have the grilled chicken, please?", "ممكن آخد الفراخ المشوية لو سمحت؟"),
      P("I'd like it without garlic.", "عايزها من غير ثوم."), P("Can we pay by card?", "ينفع ندفع بالكارت؟"),
      P("That was delicious, thank you.", "كان لذيذ، شكرًا.")],
    grammarAr: "لطلب مهذب استخدم Could I have…? أو I'd like… بدل I want المباشرة.",
    prompt: "You are at a restaurant. Order a meal and ask one question about it.",
    targetWords: ["menu", "without", "recommend"] },
  { id: "directions", titleAr: "السؤال عن الاتجاهات", titleEn: "Asking directions",
    keywords: ["direction", "street", "where", "map", "اتجاه", "شارع", "فين", "طريق"],
    vocab: [V("corner", "ناصية/ركن", "Turn left at the corner."), V("straight", "على طول", "Go straight for two minutes."),
      V("nearby", "قريب", "Is there a pharmacy nearby?"), V("opposite", "قدام/مقابل", "The bank is opposite the park."),
      V("traffic light", "إشارة مرور", "Cross at the traffic light.")],
    phrases: [P("Excuse me, how do I get to the station?", "لو سمحت، أوصل المحطة إزاي؟"),
      P("Is it far from here?", "هي بعيدة من هنا؟"), P("Should I turn left or right?", "ألف شمال ولا يمين؟"),
      P("Thanks a lot for your help.", "شكرًا جدًا على مساعدتك.")],
    grammarAr: "اسأل بـ How do I get to + مكان؟ ورد الاتجاهات غالبًا بصيغة الأمر: Turn left, Go straight.",
    prompt: "You are lost in a new city. Ask a stranger how to reach the station.",
    targetWords: ["straight", "corner", "nearby"] },
  { id: "doctor", titleAr: "عند الدكتور", titleEn: "At the doctor",
    keywords: ["doctor", "sick", "pain", "health", "دكتور", "تعبان", "ألم", "صحة"],
    vocab: [V("headache", "صداع", "I have had a headache since yesterday."), V("fever", "سخونية/حمى", "Do you have a fever?"),
      V("medicine", "دواء", "Take this medicine twice a day."), V("appointment", "موعد", "I need an appointment today."),
      V("rest", "راحة", "You need plenty of rest.")],
    phrases: [P("I've had a sore throat for two days.", "عندي التهاب حلق من يومين."),
      P("It hurts when I breathe.", "بيوجعني لما بتنفس."), P("Should I take this before meals?", "آخد ده قبل الأكل؟"),
      P("When should I come back?", "أرجع إمتى؟")],
    grammarAr: "لأعراض بدأت ولسه مستمرة استخدم المضارع التام: I've had a headache since yesterday.",
    prompt: "Describe your symptoms to a doctor and ask about the medicine.",
    targetWords: ["headache", "medicine", "appointment"] },
  { id: "university", titleAr: "في الجامعة", titleEn: "At university",
    keywords: ["university", "lecture", "exam", "study", "جامعة", "محاضرة", "امتحان", "مذاكرة"],
    vocab: [V("lecture", "محاضرة", "The lecture starts at nine."), V("assignment", "واجب/تكليف", "The assignment is due on Sunday."),
      V("deadline", "آخر موعد", "Don't miss the deadline."), V("semester", "ترم/فصل دراسي", "This semester is busy."),
      V("library", "مكتبة", "I study in the library.")],
    phrases: [P("Could you explain that point again?", "ممكن تشرح النقطة دي تاني؟"),
      P("When is the assignment due?", "الواجب تسليمه إمتى؟"), P("Can I join your study group?", "ينفع أنضم لمجموعة مذاكرتكم؟"),
      P("I missed yesterday's lecture.", "فاتتني محاضرة امبارح.")],
    grammarAr: "due يعني مستحق التسليم: The assignment is due on Sunday — مش معناها «بسبب» هنا.",
    prompt: "Talk to a classmate about a lecture you missed and an upcoming assignment.",
    targetWords: ["lecture", "assignment", "deadline"] },
  { id: "travel", titleAr: "السفر والمطار", titleEn: "Travel and airport",
    keywords: ["travel", "airport", "flight", "hotel", "سفر", "مطار", "طيارة", "فندق"],
    vocab: [V("boarding pass", "بطاقة صعود الطيارة", "Show your boarding pass."), V("luggage", "شنط/أمتعة", "My luggage is heavy."),
      V("delayed", "متأخرة", "The flight is delayed."), V("gate", "بوابة", "Go to gate twelve."),
      V("passport", "جواز سفر", "Keep your passport safe.")],
    phrases: [P("I'd like a window seat, please.", "عايز كرسي جنب الشباك لو سمحت."),
      P("Has my flight been delayed?", "طيارتي اتأخرت؟"), P("Where can I collect my luggage?", "أستلم شنطي منين؟"),
      P("I have a reservation under my name.", "عندي حجز باسمي.")],
    grammarAr: "للسؤال عن تغيير حصل ولسه أثره موجود: Has my flight been delayed? بالمضارع التام المبني للمجهول.",
    prompt: "You are at the airport and your flight is delayed. Ask for help.",
    targetWords: ["flight", "luggage", "gate"] },
  { id: "interview", titleAr: "مقابلة شغل", titleEn: "Job interview",
    keywords: ["interview", "job", "work", "career", "مقابلة", "شغل", "وظيفة"],
    vocab: [V("experience", "خبرة", "I have two years of experience."), V("skill", "مهارة", "Communication is my strongest skill."),
      V("teamwork", "شغل جماعي", "I enjoy teamwork."), V("strength", "نقطة قوة", "My strength is solving problems."),
      V("opportunity", "فرصة", "Thank you for this opportunity.")],
    phrases: [P("I am a quick learner.", "أنا بتعلم بسرعة."),
      P("I work well under pressure.", "بشتغل كويس تحت ضغط."), P("Could you tell me more about the team?", "ممكن تقولي أكتر عن الفريق؟"),
      P("I am excited about this role.", "أنا متحمس للدور ده.")],
    grammarAr: "في المقابلات ادعم كل صفة بمثال: I am organised — for example, I plan my week every Sunday.",
    prompt: "Introduce yourself in a job interview and mention one strength with an example.",
    targetWords: ["experience", "skill", "teamwork"] },
];

/** Pick a situation bank by free-text query (Arabic or English); falls back to
 *  a generic lesson built around the typed situation so typing always works. */
export function generateSituation(query: string): Situation {
  const q = query.trim().toLowerCase();
  const hit = SITUATIONS.find(s => s.keywords.some(k => q.includes(k)) || s.id === q);
  if (hit) return hit;
  const label = query.trim() || "a new situation";
  return {
    id: "custom", titleAr: `موقف: ${label}`, titleEn: label, keywords: [],
    vocab: [V("actually", "في الحقيقة", "Actually, I need some help."), V("maybe", "يمكن", "Maybe we can try another way."),
      V("exactly", "بالظبط", "That is exactly what I mean."), V("instead", "بدل كده", "Can we do it tomorrow instead?"),
      V("available", "متاح", "Are you available now?")],
    phrases: [P("Excuse me, could you help me?", "لو سمحت، ممكن تساعدني؟"),
      P("What do you suggest?", "تقترح إيه؟"), P("Let me think for a second.", "خليني أفكر ثانية."),
      P("That sounds good to me.", "ده مناسب ليا.")],
    grammarAr: "ابدأ أي موقف جديد بجملة مهذبة قصيرة، وبعدين قول طلبك مباشرة من غير مقدمات طويلة.",
    prompt: `Imagine this situation: ${label}. Say what you need and ask one question.`,
    targetWords: ["actually", "maybe", "available"],
  };
}

export interface DialogueLine { speaker: string; text: string }
export interface Dialogue {
  id: string; titleAr: string; level: string; lines: DialogueLine[];
  idioms: { phrase: string; meaningAr: string }[]; question: string; prompt: string; targetWords: string[];
}

export const DIALOGUES: Dialogue[] = [
  { id: "dlg-a2", titleAr: "قهوة مع صاحبك", level: "A2",
    lines: [
      { speaker: "Mona", text: "Hey, long time no see! How have you been?" },
      { speaker: "Karim", text: "Busy with work, but I'm hanging in there." },
      { speaker: "Mona", text: "Same here. Let's grab a coffee this weekend." },
      { speaker: "Karim", text: "Sounds like a plan. My treat this time." },
    ],
    idioms: [
      { phrase: "long time no see", meaningAr: "من زمان ما شفناش بعض" },
      { phrase: "hanging in there", meaningAr: "مكمل ومستحمل رغم الضغط" },
      { phrase: "grab a coffee", meaningAr: "نشرب قهوة على السريع" },
      { phrase: "my treat", meaningAr: "أنا اللي هعزم/هدفع" },
    ],
    question: "Who is paying for the coffee?", prompt: "Invite a friend for coffee and agree on a plan.",
    targetWords: ["weekend", "plan", "coffee"] },
  { id: "dlg-b1", titleAr: "قبل الامتحان", level: "B1",
    lines: [
      { speaker: "Sara", text: "I'm a bit nervous about tomorrow's exam." },
      { speaker: "Omar", text: "Relax, you've been hitting the books all week." },
      { speaker: "Sara", text: "True, but some topics still go over my head." },
      { speaker: "Omar", text: "Let's go over them together tonight. No big deal." },
    ],
    idioms: [
      { phrase: "hitting the books", meaningAr: "بيذاكر بجد" },
      { phrase: "go over my head", meaningAr: "مش فاهمها/فوق مستواي" },
      { phrase: "go over", meaningAr: "نراجع مع بعض" },
      { phrase: "no big deal", meaningAr: "مش مشكلة كبيرة" },
    ],
    question: "Why is Sara nervous?", prompt: "Reassure a friend before an exam and offer to study together.",
    targetWords: ["exam", "together", "tonight"] },
  { id: "dlg-b2", titleAr: "مشروع جديد في الشغل", level: "B2",
    lines: [
      { speaker: "Layla", text: "The client moved the deadline up, so we're under the gun." },
      { speaker: "Adam", text: "Then let's cut to the chase and split the tasks now." },
      { speaker: "Layla", text: "Agreed. I'll handle the design; you keep an eye on the budget." },
      { speaker: "Adam", text: "Deal. If we stay on the same page, we'll make it." },
    ],
    idioms: [
      { phrase: "under the gun", meaningAr: "تحت ضغط وقت شديد" },
      { phrase: "cut to the chase", meaningAr: "ندخل في المفيد على طول" },
      { phrase: "keep an eye on", meaningAr: "يراقب/ياخد باله من" },
      { phrase: "on the same page", meaningAr: "متفقين وفاهمين بعض" },
    ],
    question: "Why are they in a hurry?", prompt: "Discuss a tight deadline with a colleague and divide the work.",
    targetWords: ["deadline", "tasks", "budget"] },
  { id: "dlg-c1", titleAr: "قرار صعب", level: "C1",
    lines: [
      { speaker: "Nour", text: "Taking the job abroad is a big step; I keep going back and forth." },
      { speaker: "Youssef", text: "It's a double-edged sword, but opportunities like this don't grow on trees." },
      { speaker: "Nour", text: "You're right. I'll sleep on it and decide tomorrow." },
      { speaker: "Youssef", text: "Wise move. Whatever you choose, I've got your back." },
    ],
    idioms: [
      { phrase: "going back and forth", meaningAr: "متردد بين اختيارين" },
      { phrase: "a double-edged sword", meaningAr: "سلاح ذو حدين" },
      { phrase: "don't grow on trees", meaningAr: "مش متوفرة بسهولة/نادرة" },
      { phrase: "sleep on it", meaningAr: "أنام وأفكر لبكرة قبل القرار" },
      { phrase: "I've got your back", meaningAr: "أنا في ضهرك وبدعمك" },
    ],
    question: "When will Nour decide?", prompt: "Give a friend advice about a difficult decision.",
    targetWords: ["decide", "opportunity", "support"] },
];

export function lookupIdiom(dialogue: Dialogue, phrase: string) {
  return dialogue.idioms.find(i => i.phrase.toLowerCase() === phrase.trim().toLowerCase()) ?? null;
}

export interface CamObject { word: string; meaningAr: string; example: string }
export const CAM_OBJECTS: CamObject[] = [
  ["chair", "كرسي"], ["table", "ترابيزة"], ["door", "باب"], ["window", "شباك"], ["book", "كتاب"],
  ["phone", "موبايل"], ["laptop", "لابتوب"], ["cup", "كوباية"], ["key", "مفتاح"], ["bag", "شنطة"],
  ["shoes", "جزمة/حذاء"], ["watch", "ساعة يد"], ["glasses", "نضارة"], ["pen", "قلم"], ["notebook", "كراسة/دفتر"],
  ["bottle", "إزازة"], ["plate", "طبق"], ["spoon", "معلقة"], ["mirror", "مراية"], ["lamp", "لمبة/أباجورة"],
  ["bicycle", "عجلة/دراجة"], ["car", "عربية"], ["tree", "شجرة"], ["cat", "قطة"],
].map(([word, meaningAr]) => ({ word, meaningAr, example: `This is a ${word}. I use it every day.` }));

/** Honest lookup: matches a typed/picked object name against the local bank.
 *  No fake vision — returns null when the object is not in the bank. */
export function lookupObject(name: string): CamObject | null {
  const q = name.trim().toLowerCase();
  if (!q) return null;
  return CAM_OBJECTS.find(o => o.word === q)
    ?? CAM_OBJECTS.find(o => o.word.startsWith(q) || q.startsWith(o.word))
    ?? null;
}
