import type { StudioProfileId } from "./profiles";
import type { WeddingHousehold, WeddingProject } from "./domain";

type Example = {
  name: string;
  inside: string;
  gift: string;
  memory: string;
  body: string;
};

const wedding: Record<number, Example> = {
  1: {
    name: "Maya and Eli Reed", inside: "Maya and Eli", gift: "The linen napkins",
    memory: "Maya showed us the fan fold",
    body: "We used your linen napkins for our first Sunday dinner back home. Maya, I finally got your fan fold right on the fourth try. Thank you for teaching me!",
  },
  2: {
    name: "Priya Shah", inside: "Priya", gift: "The blue serving bowl",
    memory: "Lemons at the rehearsal dinner",
    body: "Thank you for the blue serving bowl. We filled it with lemons the way you did at the rehearsal dinner. It makes our tiny kitchen feel ready for company.",
  },
  3: {
    name: "Theo Ellis", inside: "Theo", gift: "The picnic blanket",
    memory: "Lunch in the park",
    body: "Thank you for the picnic blanket. We took it to the park with the last two slices of wedding cake. Next time we’ll save you a slice!",
  },
  7: {
    name: "June Bell", inside: "Aunt June", gift: "The garden trowel",
    memory: "Our first garden",
    body: "We planted basil with your garden trowel this morning. Thank you for getting our first garden started. We’re saving the first batch of pesto for you.",
  },
};
const kids: Record<number, Example> = {
  1: {
    name: "Sam Finch", inside: "Sam", gift: "The watercolor paints", memory: "Mixing colors",
    body: "Thank you for the watercolor paints! I mixed blue and yellow to paint a green garden. Let’s paint together next time.",
  },
  2: {
    name: "Lila Park", inside: "Lila", gift: "The puzzle", memory: "Finding the corners",
    body: "I started the puzzle you gave me. I found all four corners! Thanks for coming to my party and helping me blow out the candles.",
  },
};
const group: Record<number, Example> = {
  1: {
    name: "Robin Finch", inside: "Robin", gift: "An afternoon by the lake", memory: "The picnic",
    body: "I found our picnic photo from the lake. Remember how we stayed until the fireflies came out? I’d love another evening like that with you.",
  },
  2: {
    name: "Jo Marsh", inside: "Jo", gift: "A family update", memory: "Your tomato seedlings",
    body: "The tomatoes you gave us have taken over the porch. We picked enough for our first batch of sauce. Come over for dinner soon!",
  },
};
export const scarfNote = "Thank you for the red scarf. I wore it on the walk home after Christmas dinner, and it kept me warm all the way through the snow.";
const christmas: Record<number, Example> = {
  1: {
    name: "Clara Finch", inside: "Aunt Clara", gift: "The red scarf", memory: "The walk home",
    body: scarfNote,
  },
  2: {
    name: "Owen Vale", inside: "Owen", gift: "A book of bread recipes", memory: "Christmas morning",
    body: "Thank you for the bread book! We picked out the rosemary loaf on Christmas morning. I’ll bring you the first one out of the oven.",
  },
  3: { name: "Ada Reed", inside: "Ada", gift: "The mittens", memory: "Our snowy walk", body: "Thank you for the mittens. They kept my hands warm on our snowy walk after Christmas lunch." },
  4: { name: "Max Park", inside: "Max", gift: "The puzzle", memory: "Boxing Day", body: "We spent the day after Christmas at the kitchen table working on your puzzle. Thank you for such a lovely, slow afternoon." },
  5: { name: "Ivy Ford", inside: "Ivy", gift: "The cinnamon rolls", memory: "Christmas breakfast", body: "Your cinnamon rolls made the whole house smell wonderful on Christmas morning. Thank you for getting up so early to bake them for us." },
};

export function studioExamples(profile: StudioProfileId, holiday: boolean) {
  if (profile === "wedding") return wedding;
  if (profile === "kids") return kids;
  return holiday ? christmas : group;
}

// Never use the IDs alone to decide whether an existing draft can be replaced.
export function untouchedSample(project: WeddingProject, rows: WeddingHousehold[]) {
  return project.sampleProject === true && project.revision === 1 &&
    project.cover.kind === "preset" && !project.activeBatchId && !project.purchasedCount &&
    rows.length > 0 && rows.length === project.householdCount &&
    rows.every(row => /^sample_\d{3}$/.test(row.id) && row.revision === 1);
}

// Revision one excludes edits and imports. Callers also prove owner and occasion.
export function untouchedEmptyProject(project: WeddingProject, rows: WeddingHousehold[]) {
  return !project.sampleProject && project.revision===1 && project.cover.kind==='preset' &&
    !project.activeBatchId && !project.paymentReconciliationRequired && !project.purchasedCount &&
    project.householdCount===0 && rows.length===0 && project.templates.length===0;
}
