import { Prelander, prelanderMetadata, type PrelanderSearchParams, type PrelanderStory } from "../soulmate-reading/prelander";

const story = {
  path: "/marriage-reading",
  title: "I Wanted to Know If I’d Marry My Boyfriend. My Palm Reading Gave Me a Better Question",
  description: "I’d been practising how to bring up marriage for weeks. A reading about my own habits helped me figure out what I wanted to ask him over chai.",
  author: "Meera Shah",
  hero: {
    src: "/discover-assets/india/marriage-reading-hero.webp",
    alt: "An Indian couple talking over two cups of chai at home",
    caption: "The conversation over chai.",
  },
  intro: [
    "My boyfriend and I had been together for nearly three years. We could decide what to eat on a Sunday in about twelve seconds. We also knew exactly how to dodge the marriage question when someone brought it up at a family lunch. He’d reach for the water jug. I’d ask whether anyone wanted more rice.",
    "One evening he sent me two train options for a trip we were planning, and I caught myself wondering whether he thought about the next few years as easily as he thought about the next long weekend. I typed ‘Where do you see this going?’ in our chat. Then I closed it and sent him a thumbs-up for the earlier train.",
    "A few nights later I opened AstroRekha at the kitchen table. I’d seen palm readings before and always wondered what someone would make of the line that curved across the top of my hand. I took the photo while the rain hit the window. I was still thinking about the message I’d typed.",
  ],
  process: [
    "The reading started with questions about me. I entered my birth date, time and birthplace for the Birth Chart, then took a clear photo of my left palm. I moved closer to the kitchen light so the camera could see the lines near the base of my fingers.",
    "I opened the Palm Reading and Birth Chart separately in Reports. One began with the shape and lines of my hand. The other used my birth details. I noticed that I kept slowing down at the passages about how I handle conversations that matter to me.",
  ],
  scanCaption: "The palm photo starts with your own left hand in clear, even light.",
  steps: [
    "Answer the onboarding questions and enter your own birth date, time and birthplace.",
    "Take or upload a clear photo of your left palm with the whole hand in frame.",
    "Choose a reading option and open your Palm Reading and any bundled reports from Reports once unlocked.",
  ],
  takeawayIntro: "As I read, I thought back to little things we already did together. Those were easier to talk about than the big question I’d been rehearsing.",
  takeaways: [
    {
      title: "The heart line made me think about timing",
      body: "I can happily tell him when I’m annoyed about a missed call. If the conversation is important, I sometimes save it for a perfect moment and then let the moment pass. Reading about how I express myself made me think of the message sitting unfinished in my head.",
    },
    {
      title: "I pictured an ordinary weekday",
      body: "My first image of marriage had been a wedding photo. That night I pictured who would call our parents on the way home, how we’d share an evening after a long day, and whether we’d be willing to move cities for one another. Those were things I really wanted to know.",
    },
    {
      title: "I found a way to bring it up",
      body: "Instead of starting with a timeline, I wanted to ask what he hoped we could build together. I could say what I meant by that. I wanted us both to be able to talk about money, time with family and what we’d do if our plans pulled us in different directions.",
    },
    {
      title: "I asked him while we were making chai",
      body: "He was looking for the good strainer, which I’d put in the wrong drawer. I asked whether he’d thought about us getting married someday. He stopped looking for the strainer and sat down. We talked for long enough that I had to warm up my tea. I was glad I’d finally heard his answer in his own words.",
    },
  ],
  quote: "The next time I wanted to know what he was thinking, I could ask him over chai.",
  closing: {
    src: "/discover-assets/india/soulmate-story-tuesday.webp",
    alt: "Two mugs and an open notebook on a wooden table",
    caption: "The big conversation began on an ordinary evening.",
  },
  questions: [
    {
      question: "Which part of the Palm Reading talks about relationships?",
      answer: "Look for the Heart Line. It covers themes like how you express feelings and connect with people.",
    },
    {
      question: "Do I need my boyfriend’s birth details?",
      answer: "You use your own birth date, birth time and birthplace for your Birth Chart, and your own palm photo for the Palm Reading.",
    },
    {
      question: "Does the Birth Chart have a relationship section?",
      answer: "Yes. Look for Love, Marriage & Relationships in your Birth Chart. It covers themes around love and partnership.",
    },
    {
      question: "Where do I open my reading?",
      answer: "Go to Reports in your AstroRekha account and open Palm Reading. If you have a Birth Chart, it appears there as its own report.",
    },
  ],
  readingNote: "Explore the interpretations in your Palm Reading and Birth Chart.",
  closingCopy: [
    "The next step for me was a conversation I’d been putting off. The reading helped me put into words what I wanted to talk about.",
    "If you’re curious about your own reading, begin with your palm photo and birth details.",
  ],
} satisfies PrelanderStory;

export const metadata = prelanderMetadata(story);

export default function MarriageReadingPage({ searchParams }: { searchParams: Promise<PrelanderSearchParams> }) {
  return <Prelander story={story} searchParams={searchParams} />;
}
