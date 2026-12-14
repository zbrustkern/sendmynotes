import { scarfNote } from "./examples";

export type StudioProfileId = 'corporate' | 'wedding' | 'kids';

export type StudioTrustItem = {
  readonly title: string;
  readonly body: string;
};

export type StudioFaqItem = {
  readonly question: string;
  readonly answer: string;
};

export const STUDIO_PROFILES = {
  corporate: {
    label: 'Group cards', path: '/send/group', heading: 'A personal card for everyone on your list.',
    description: 'Choose a design or upload your own. Send a family update, a hello, or a note to someone you work with. We write your words in real ink and mail each card.',
    hubSummary: 'Send a family update, a seasonal hello, or personal notes to clients and colleagues.',
    supportEmail: 'support@sendmynotes.com',
    start: 'Start my group cards', artwork: 'finished card front', artworkLabel: 'Upload your card front', list: 'recipient list', recipient: 'recipient', collaborator: 'co-editor', detail: 'Personal detail', sampleSize: 50,
    defaultBody: 'I was thinking of you and wanted to put a little hello in your mailbox. I hope we get a chance to catch up soon.', defaultSignOff: 'Warmly,',
    suggestedFonts: ['hwDavid','hwWill','hwCaitlin'], sampleBody: 'I came across the photo from our picnic by the lake and thought of you. I still remember the afternoon we spent there together.', sampleSignOff: 'Warmly,\nMorgan',
    context: 'A personal note from an individual sender. Match the occasion and voice they supplied, including professional correspondence when requested. With no details, write a warm hello. Mention a meeting, gift or relationship only when supplied.',
    trustItems: [
      {
        title: 'Real ballpoint ink, never printed',
        body: 'Real ballpoint pens write your greeting, personal message, and signature on folded 120 lb vellum cardstock.',
      },
      {
        title: 'Your own artwork or stationery',
        body: 'Upload a finished card front or pick a studio design in portrait or landscape orientation.',
      },
      {
        title: 'Shared note or individual wording',
        body: 'Send one thoughtful message to the whole list or personalize individual cards from your spreadsheet.',
      },
      {
        title: 'Mail in batches as you go',
        body: 'Mail ready envelopes now while any unfinished rows stay saved in your private project.',
      },
    ] as readonly StudioTrustItem[],
    faqItems: [
      {
        question: 'Are these written with real pens?',
        answer: 'Yes. Precision pen-holding equipment writes your greeting, message, and signature with real ballpoint pens on folded A2 (4.25 × 5.5 in portrait or 5.5 × 4.25 in landscape) 120 lb vellum cards — never printed fonts. Each card mails in a white envelope with your personal return address, a First-Class USPS stamp, and a Phoenix, Arizona postmark.',
      },
      {
        question: 'Can I test one card to myself first?',
        answer: 'Yes. Start your project for free, add your own address, and mail 1 domestic card to yourself for $9 before mailing the rest of your list. Each checkout is priced by the cards selected in that order ($9 for 1–10, $7.50 for 11–25, $7 for 26–99, and $6.50 for 100+; international adds $5 per envelope).',
      },
      {
        question: 'How long do preparation and delivery take?',
        answer: 'Preparation typically takes 1–2 business days depending on order size and queue, followed by an estimated 2–7 business days for domestic USPS First-Class transit from Phoenix, Arizona. International delivery varies by country.',
      },
      {
        question: 'Can I switch devices or invite a co-editor?',
        answer: 'Yes. Your recipient list and designs stay private to your project. You can create a one-time private link anytime to continue on your laptop or invite a co-editor. Need help with an order? Email support@sendmynotes.com.',
      },
    ] as readonly StudioFaqItem[],
  },
  wedding: {
    label: 'Wedding thank-yous', path: '/thank-you/wedding', heading: 'Your wedding thank\u2011yous, written in real pen and ink.',
    description: 'Upload your wedding photo, import your guest and gift list, and personalize each note. We address, stamp and mail the cards for you.',
    hubSummary: 'Upload your wedding photo, import your guest and gift list, and write together with your partner.',
    supportEmail: 'support@sendmynotes.com',
    start: 'Start my thank-you cards', artwork: 'wedding photo', artworkLabel: 'Upload your wedding photo', list: 'guest and gift list', recipient: 'guest', collaborator: 'partner', detail: 'Gift or gesture', sampleSize: 100,
    defaultBody: 'Your kindness means so much to us as we begin this new chapter. We wanted to send you a personal thank-you and let you know how much we appreciate you.', defaultSignOff: 'With love,',
    suggestedFonts: ['hwAnita','hwChase','hwWill'], sampleBody: 'Thank you for celebrating with us. It meant so much to have you there as we started our life together.', sampleSignOff: 'With love,\nAlex & Jamie',
    context: 'A wedding thank-you from the sender or couple. Use only the supplied gift, gesture and memory.',
    trustItems: [
      {
        title: 'Real ballpoint ink, never printed',
        body: 'Real ballpoint pens write your greeting, personal note, and signature on folded 120 lb vellum cardstock.',
      },
      {
        title: 'Write together with your partner',
        body: 'Invite your spouse to edit from their own phone or laptop so you can divide the list and finish together.',
      },
      {
        title: 'Import from Zola, The Knot, or a spreadsheet',
        body: 'Keep each guest’s gift beside their card so every note feels genuinely personal.',
      },
      {
        title: 'Missing addresses? Text a private link',
        body: 'Send a guest a quick private link to enter their own mailing address while you write their note.',
      },
    ] as readonly StudioTrustItem[],
    faqItems: [
      {
        question: 'Are these actually written with real pens?',
        answer: 'Yes. Precision pen-holding equipment writes your greeting, personal note, and signature with real ballpoint pens on folded A2 (4.25 × 5.5 in portrait or 5.5 × 4.25 in landscape) 120 lb vellum cards — never printed fonts. Each card goes in a white envelope with your personal return address, a First-Class USPS stamp, and a Phoenix, Arizona postmark.',
      },
      {
        question: 'Can I mail 1 card to myself first for $9?',
        answer: 'Yes. Start your project for free, design your front, add your own address, and mail 1 card to yourself for $9 before mailing your full list. Each checkout is priced by the cards selected in that order — for example, 100 domestic cards together cost $650 ($6.50 each), while mailing 1 card first ($9) and 99 later ($693) totals $702.',
      },
      {
        question: 'How long do preparation and USPS delivery take?',
        answer: 'Preparation typically takes 1–2 business days depending on order size and queue, followed by an estimated 2–7 business days for domestic USPS First-Class transit from Phoenix, Arizona. International delivery timing varies by destination country.',
      },
      {
        question: 'What if I’m missing guest addresses or have international guests?',
        answer: 'You can add any guest without an address and text them a private link to enter their own mailing address — you review and approve it before sending. Cards waiting on an address stay saved in your project while you mail the ready ones. International envelopes are supported for an additional $5 per envelope.',
      },
      {
        question: 'Is my guest list private, and can I switch between my phone and laptop?',
        answer: 'Yes. Your photos, notes, and guest list stay private to your project. Anytime you want to move from your phone to your laptop — or invite your partner to help — generate a one-time private link right inside your workspace.',
      },
      {
        question: 'What if a card arrives damaged or there is a problem with my order?',
        answer: 'Email support@sendmynotes.com with your order reference and we will make it right. You can also review our return policy anytime in the footer below.',
      },
    ] as readonly StudioFaqItem[],
  },
  kids: {
    label: 'Kids’ birthday thank-yous', path: '/thank-you/kids-birthday', heading: 'A little thank\u2011you after a big birthday.',
    description: 'Choose a party photo or your child’s drawing, add the people who came, and help your child send each of them a handwritten thank-you.',
    hubSummary: 'Turn a party photo or your child’s drawing into handwritten thank-you cards for every guest.',
    supportEmail: 'support@sendmynotes.com',
    start: 'Start birthday thank-yous', artwork: 'party photo or drawing', artworkLabel: 'Upload a party photo or drawing', list: 'party list', recipient: 'party guest', collaborator: 'co-editor', detail: 'Gift or party detail', sampleSize: 12,
    defaultBody: 'Thank you for helping make my birthday special! It makes me happy to send you a little note.', defaultSignOff: 'Thank you,',
    suggestedFonts: ['hwKate','hwCaitlin','hwChase'], sampleBody: 'Thank you for coming to my birthday! I loved laughing together and sharing the cake with you.', sampleSignOff: 'Your friend,\nRobin',
    context: 'A parent or guardian is helping a child write a birthday thank-you. Use simple, warm words. Do not infer a child’s age or a gift.',
    trustItems: [
      {
        title: 'Real ballpoint ink, never printed',
        body: 'Real ballpoint pens write each thank-you note and signature on folded 120 lb vellum cardstock.',
      },
      {
        title: 'Use a party photo or drawing',
        body: 'Put a favorite birthday snapshot or your child’s own artwork right on the front of the card.',
      },
      {
        title: 'Simple notes for every guest',
        body: 'Keep each present beside the guest’s name so it’s easy to help your child write a warm thank-you.',
      },
      {
        title: 'Missing addresses? Text a private link',
        body: 'Text a parent a quick private link so they can fill in their own mailing address.',
      },
    ] as readonly StudioTrustItem[],
    faqItems: [
      {
        question: 'Are these written with real pens?',
        answer: 'Yes. Precision pen-holding equipment writes your child’s note and signature with real ballpoint pens on folded A2 (4.25 × 5.5 in portrait or 5.5 × 4.25 in landscape) 120 lb vellum cards — never printed fonts. White envelopes include your personal return address, a First-Class USPS stamp, and a Phoenix, Arizona postmark.',
      },
      {
        question: 'How does pricing work?',
        answer: 'You can design your card and add your guest list for free, and pay only for the cards you mail: $9 each for 1–10 domestic cards, $7.50 each for 11–25, $7 for 26–99, and $6.50 for 100+. International envelopes add $5 each.',
      },
      {
        question: 'How long do preparation and delivery take?',
        answer: 'Preparation typically takes 1–2 business days, followed by an estimated 2–7 business days for domestic USPS First-Class transit from Phoenix, Arizona.',
      },
      {
        question: 'What if I don’t have a friend’s address yet?',
        answer: 'Add the guest anyway and text their parent a private link to enter their mailing address — you approve it before sending. Questions? Email support@sendmynotes.com.',
      },
    ] as readonly StudioFaqItem[],
  },
} as const;

export function studioProfileId(value: unknown): StudioProfileId {
  return value === 'corporate' || value === 'kids' ? value : 'wedding';
}
export function studioProfile(value: unknown) { return STUDIO_PROFILES[studioProfileId(value)]; }
export function studioProfileFromPath(path: string): StudioProfileId {
  if(path === '/send/group' || path.startsWith('/send/group/')) return 'corporate';
  if(path === '/thank-you/kids-birthday' || path.startsWith('/thank-you/kids-birthday/')) return 'kids';
  return 'wedding';
}

export const CHRISTMAS_PATH = "/send/group/christmas-thank-you";
export type GroupOccasion = "christmas-thank-you";

export function entryProfile(profile: unknown, occasion?: GroupOccasion) {
  if (profile !== "corporate" || occasion !== "christmas-thank-you") return studioProfile(profile);
  return {
    ...STUDIO_PROFILES.corporate,
    label: "Christmas thank-yous",
    path: CHRISTMAS_PATH,
    heading: "Christmas thank-yous, taken care of.",
    description: "Thank the people who made Christmas special. Write a few words about each gift and we’ll mail a handwritten card to everyone on your list.",
    start: "Send my thank-yous",
    sampleSize: 5,
    detail: "Christmas gift or memory",
    sampleBody: scarfNote,
    sampleSignOff: "With love,\nMorgan",
    defaultBody: "Thank you for making Christmas so special. I’m thinking of you and sending lots of love.",
    defaultSignOff: "With love,",
  };
}
