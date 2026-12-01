export type StudioProfileId = 'corporate' | 'wedding' | 'kids';

export const STUDIO_PROFILES = {
  corporate: {
    label: 'Group cards', path: '/send/group', heading: 'A personal card for everyone on your list.',
    description: 'Choose a design or upload your own. Send a family update, a hello, or a note to someone you work with. We write your words in real ink and mail each card.',
    start: 'Start my group cards', artwork: 'finished card front', artworkLabel: 'Upload your card front', list: 'recipient list', recipient: 'recipient', collaborator: 'co-editor', detail: 'Personal detail', sampleSize: 50,
    defaultBody: 'I was thinking of you and wanted to put a little hello in your mailbox. I hope we get a chance to catch up soon.', defaultSignOff: 'Warmly,',
    suggestedFonts: ['hwDavid','hwWill','hwCaitlin'], sampleBody: 'I came across the photo from our picnic by the lake and thought of you. I still remember the afternoon we spent there together.', sampleSignOff: 'Warmly,\nMorgan',
    context: 'A personal note from an individual sender. Match the occasion and voice they supplied, including professional correspondence when requested. With no details, write a warm hello. Mention a meeting, gift or relationship only when supplied.',
  },
  wedding: {
    label: 'Wedding thank-yous', path: '/thank-you/wedding', heading: 'Your wedding thank-yous, written in real pen and ink.',
    description: 'Upload your wedding photo, import your guest and gift list, and personalize each note. We address, stamp and mail the cards for you.',
    start: 'Start my thank-you cards', artwork: 'wedding photo', artworkLabel: 'Upload your wedding photo', list: 'guest and gift list', recipient: 'guest', collaborator: 'partner', detail: 'Gift or gesture', sampleSize: 100,
    defaultBody: 'Your kindness means so much to us as we begin this new chapter. We wanted to send you a personal thank-you and let you know how much we appreciate you.', defaultSignOff: 'With love,',
    suggestedFonts: ['hwAnita','hwChase','hwWill'], sampleBody: 'Thank you for celebrating with us and for the thoughtful linen napkins. We think of you every time we set the table.', sampleSignOff: 'With love,\nAlex & Jamie',
    context: 'A wedding thank-you from the sender or couple. Use only the supplied gift, gesture and memory.',
  },
  kids: {
    label: 'Kids’ birthday thank-yous', path: '/thank-you/kids-birthday', heading: 'A little thank-you after a big birthday.',
    description: 'Choose a party photo or your child’s drawing, add the people who came, and help your child send each of them a handwritten thank-you.',
    start: 'Start birthday thank-yous', artwork: 'party photo or drawing', artworkLabel: 'Upload a party photo or drawing', list: 'party list', recipient: 'party guest', collaborator: 'co-editor', detail: 'Gift or party detail', sampleSize: 12,
    defaultBody: 'Thank you for helping make my birthday special! It makes me happy to send you a little note.', defaultSignOff: 'Thank you,',
    suggestedFonts: ['hwKate','hwCaitlin','hwChase'], sampleBody: 'Thank you for coming to my birthday! I loved laughing together and sharing the cake with you.', sampleSignOff: 'Your friend,\nRobin',
    context: 'A parent or guardian is helping a child write a birthday thank-you. Use simple, warm words. Do not infer a child’s age or a gift.',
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
