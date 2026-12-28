import { Prelander, prelanderMetadata, type PrelanderSearchParams, type PrelanderStory } from "../soulmate-reading/prelander";

const story = {
  path: "/career-reading",
  title: "I Kept Refreshing My Inbox for a Job Reply. Then I Tried a Palm Reading",
  description: "Between applications, I opened AstroRekha out of curiosity. I ended up going back through my old work and noticing something I’d left off every CV.",
  author: "Riya Mehta",
  hero: {
    src: "/discover-assets/india/career-reading-hero.webp",
    alt: "An Indian woman at a wooden table with her laptop, notebook and a cup of chai",
    caption: "A morning between job applications.",
  },
  intro: [
    "I opened my inbox while the milk was still boiling. The newest message was a receipt from the grocery app. Below it sat three applications in a folder I had optimistically named Follow Up. I’d been out of work since my contract ended, and by then I could refresh the inbox before the kettle clicked off.",
    "At lunch the day before, my sister had asked which part of my last job I missed. I said I missed having somewhere to be on Mondays. She let that sit for a moment, then asked which part of the actual work I missed. I told her I’d think about it.",
    "The next morning I left my phone by the window and opened AstroRekha. I’d never taken a photo of my palm before. I figured it would give me something different to read while I drank my tea. My sister’s question was still on my mind.",
  ],
  process: [
    "The first few screens asked about me, including my birth date, birth time and birthplace for the Birth Chart. For the Palm Reading I held my left hand open in the light. I’d taken dozens of pictures of documents for applications that week. This was the first time I’d turned the camera on my hand.",
    "I chose the option with Palm Reading and Birth Chart. The palm interpretation began with the lines on my hand, while the birth chart used the details I’d entered. I read them separately, with the notebook I’d been using to keep track of applications open to a fresh page.",
  ],
  scanCaption: "Even light by the window makes the palm and fingers easier to see.",
  steps: [
    "Answer the onboarding questions and enter your birth date, time and birthplace.",
    "Take or upload a clear photo of your left palm in even light.",
    "Choose a reading option. Look for a bundle with Birth Chart if you want to explore its career section alongside your Palm Reading.",
  ],
  takeawayIntro: "I skimmed the reading at first, the way I’d been skimming job listings. Then I slowed down at the part about work and opened a folder I hadn’t touched since my last day.",
  takeaways: [
    {
      title: "I thought about a good day at my last job",
      body: "A colleague had once asked me to show her how I kept track of supplier deadlines. I’d drawn the whole process on the back of a printout. Three people ended up using it. It took me a minute to remember, because I’d filed it under ‘helping out’ and never thought of it as something I’d done well.",
    },
    {
      title: "I read the career section of the birth chart",
      body: "The section gave me a reason to think about what I enjoy at work. I like catching the detail that’s holding up a project, then making it easier for everyone else to see what needs doing. That’s more specific than ‘detail-oriented’, which had been sitting at the top of my CV for years.",
    },
    {
      title: "I read one old application again",
      body: "I’d pasted the same summary into a role that was mostly reporting and a role that was mostly coordination. The second one was closer to the work I missed. I took the example about supplier deadlines out of my notebook and wrote it into the draft for that role.",
    },
    {
      title: "I finally answered my sister",
      body: "That evening I sent her a voice note. I said I missed the part where three people had three different versions of what was happening and I could get them onto the same page. She said, ‘Write that down before you forget how you said it.’ I did.",
    },
  ],
  quote: "I was waiting for someone to reply. The question I could answer that morning was what work I actually missed.",
  closing: {
    src: "/discover-assets/india/career-reading-notebook.webp",
    alt: "An open notebook, pen, closed laptop and cup of chai on a wooden table",
    caption: "I finished the morning with one example I wanted to put back into my CV.",
    height: 841,
  },
  questions: [
    {
      question: "What does the career section cover?",
      answer: "It looks at professional strengths and the kinds of work you might enjoy. It’s the part Riya read when she was thinking about her next job.",
    },
    {
      question: "What kind of palm photo do I need?",
      answer: "Take or upload a clear photo of your left palm. Use even light and keep your whole hand, including your fingers, in the frame.",
    },
    {
      question: "Where do I find the career section?",
      answer: "Open Birth Chart from Reports and look for Career & Profession.",
    },
    {
      question: "What details do I need for a Birth Chart?",
      answer: "Your birth date, birth time and birthplace. You’ll enter these when you start the reading.",
    },
  ],
  readingNote: "Look for Birth Chart in the reading bundle to explore the career section.",
  closingCopy: [
    "I opened the reading with half a cup of tea left. By the time I closed it, I had a better answer to the question my sister had asked.",
    "Begin with your own palm photo and birth details. Choose a bundle with Birth Chart if you’re curious about the Career & Profession section.",
  ],
} satisfies PrelanderStory;

export const metadata = prelanderMetadata(story);

export default function CareerReadingPage({ searchParams }: { searchParams: Promise<PrelanderSearchParams> }) {
  return <Prelander story={story} searchParams={searchParams} />;
}
