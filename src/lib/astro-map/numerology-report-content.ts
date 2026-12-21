/** Original editorial draft for the reviewed 1 / 3 / 7 / 4 / 3 number profile. */
export interface NumerologyChapter {
  title: string;
  subtitle: string;
  anchor: string;
  opening: string;
  depth: string;
  support: string;
  practice: string;
  prompt: string;
}

export const NUMEROLOGY_CORE_CHAPTERS: NumerologyChapter[] = [
  {
    title: 'The courage to begin',
    subtitle: 'Birthday number 1 / Initiative, independence and ownership',
    anchor: 'Your natural starting point',
    opening: 'The 1 in your birthday reading symbolizes initiative: the impulse to make a choice, begin an experiment or take responsibility when a direction is still unclear. For you, this theme sits alongside a reflective 7 and an expressive 3. Your strongest version of independence may therefore be less about being the loudest person and more about having an idea you have considered carefully, then giving it a clear voice.',
    depth: 'Ownership becomes useful when it gives you room to act without requiring you to carry everything. A possible pressure point is treating assistance as a loss of authority, or judging a first attempt as if it should already prove your ability. This reading invites a more flexible understanding of leadership: you can initiate the work, invite expertise and revise your approach while remaining responsible for the direction.',
    support: 'Choose situations where responsibility and decision-making authority are clear. A bounded project can suit this theme better than a vague invitation to take charge. Define the result, the resources available and where another person has the final say. Your inner 4 adds an important counterweight: a dependable process helps the first step become something you can sustain.',
    practice: 'Pick one idea you have been waiting for permission to explore. Give it a small, reversible first step and a realistic finish point. Ask one person for input on a specific uncertainty. At the end, evaluate what the attempt taught you rather than whether it made you look immediately capable.',
    prompt: 'Where could I take ownership without needing to do every part alone?',
  },
  {
    title: 'A life expressed in your own voice',
    subtitle: 'Life path 3 / Expression, creativity and shared understanding',
    anchor: 'A recurring direction for growth',
    opening: 'Your life path 3 centers the symbolic themes of expression and creative exchange. It invites you to turn an observation into something another person can understand, enjoy or use. That does not require a public career or an outgoing personality. Writing a clear explanation, designing an experience, teaching a skill or bringing a thoughtful idea into a conversation can all give this theme a meaningful place in ordinary life.',
    depth: 'The repeated 3 in your profile makes voice a particularly useful thread to explore. Your outward expression also carries this number, while your name number 7 asks for substance behind what is shared. The combination suggests a productive question: how can you make an idea accessible without flattening its depth? Your contribution may feel more satisfying when communication helps people see something more clearly, rather than simply attracting attention.',
    support: 'Give creative work a container. Too many unfinished possibilities can dilute the enjoyment that started them. Your inner 4 can support the 3 through a regular working rhythm, a limited scope and a definition of finished. Feedback is most useful when it addresses the work itself: what was understood, what was memorable and what still needs clarification.',
    practice: 'Choose one format for a short piece of expression this week: a page, a demonstration, a sketch or a conversation. Build it around one idea and one audience. Finish a small version, then ask what the other person took away. Let that answer guide the next revision.',
    prompt: 'What do I understand that I could explain in a more useful or engaging way?',
  },
  {
    title: 'Depth behind the surface',
    subtitle: 'Name number 7 / Inquiry, discernment and independent thought',
    anchor: 'The central theme in your supplied name',
    opening: 'The name Anay Tripathy carries a 7 in this reading, traditionally associated with inquiry and the search for meaning. This adds a quieter layer to your expressive 3: an invitation to investigate what lies beneath an attractive explanation. You may find this theme useful when deciding which ideas deserve your time, how much evidence is enough to proceed and what makes an activity personally worthwhile.',
    depth: 'Depth can become a strength when it improves understanding. It becomes less useful when every unanswered question is treated as a reason to postpone participation. The 7 theme does not ask you to withdraw from the world or distrust other people. It invites discernment: notice the difference between a genuine gap in information and the wish to remove every possibility of being mistaken before you act.',
    support: 'Protect some uninterrupted time for reading, reflection or focused problem-solving, then give those insights somewhere to go. Your 3 can translate what you discover, and your birthday 1 can help you test it. A useful rhythm is to explore a question privately, explain your current understanding plainly and let real feedback reveal what needs another look.',
    practice: 'Write one question that matters to a current project. List what you know, what you are assuming and what you can check next. Set a stopping point for this round of research. When you reach it, make the smallest decision the available information can reasonably support.',
    prompt: 'Is another round of research adding understanding, or delaying a useful first step?',
  },
  {
    title: 'A foundation you can rely on',
    subtitle: 'Inner motivation 4 / Stability, order and dependable effort',
    anchor: 'What may help an undertaking feel worthwhile',
    opening: 'Your inner motivation 4 introduces the symbolic need for a dependable foundation. Alongside the creativity of 3 and the questioning of 7, it points toward the satisfaction of making something work consistently. This can be as ordinary as a clear agreement, a manageable schedule or a process that allows you to return to meaningful work without rebuilding the conditions from scratch every time.',
    depth: 'A useful distinction in this part of your reading is the difference between support and control. Structure supports you when it reduces avoidable friction. It becomes restrictive when a changed plan feels like proof that the entire effort has failed. Your profile includes both a wish to explore and a wish to feel prepared; neither needs to cancel the other. A good foundation leaves space for adjustment.',
    support: 'Build routines around the parts of life that genuinely benefit from repetition. Keep them small enough to maintain during an ordinary week. Make responsibilities explicit when you work with others, and separate what has been agreed from what you are silently expecting. Dependability is easier to experience when it is visible in shared actions rather than assumed from good intentions.',
    practice: 'Choose one recurring source of friction and create a simple support for it: a checklist, a dedicated work period or an agreed handoff. Try it for a week. Keep only the parts that make the task easier to begin or complete; remove rules that create more work than they save.',
    prompt: 'What small structure would give me more freedom instead of another obligation?',
  },
  {
    title: 'The impression your voice creates',
    subtitle: 'Outward expression 3 / Approachability, language and imagination',
    anchor: 'How the profile describes your outward style',
    opening: 'Your outward expression 3 echoes your life path, making communication a repeated motif in this reading. This number is associated with a lively presentation of ideas, an interest in possibilities and the ability to make an exchange feel engaging. Treat it as a style to explore, not a verdict on how everyone sees you. Context, confidence and experience all shape the impression you actually make.',
    depth: 'An expressive surface can sometimes hide a more deliberate interior. Your 7 theme makes room for private reflection, while your inner 4 values steadiness. You do not have to keep an interaction entertaining when you need time to think, and you do not have to sound certain to be worth listening to. A more complete expression of your profile includes both your enthusiasm and the limits of what you know.',
    support: 'Let clarity carry as much weight as charm. State the main point before adding possibilities, and distinguish an idea you are exploring from a commitment you are making. In a group, leave room for quieter contributions rather than taking responsibility for all the momentum. Communication becomes more trustworthy when interest is paired with accurate expectations.',
    practice: 'In your next important exchange, notice whether your tone matches your actual position. If you need time, say when you can respond. If you are excited but undecided, name both. End with a brief statement of what has been agreed so that a warm conversation also leaves a clear next step.',
    prompt: 'Does the way I present myself leave room for what I actually need and believe?',
  },
];

export const NUMEROLOGY_APPLIED_CHAPTERS: NumerologyChapter[] = [
  {
    title: 'Let your strengths work together',
    subtitle: 'Initiative, expression, depth and structure in one picture',
    anchor: 'Birthday 1 / Life path 3 / Name 7 / Inner motivation 4',
    opening: 'The most useful part of your profile is the conversation between its themes. The 1 begins, the 7 investigates, the 3 gives an idea a form others can understand, and the 4 builds a way to sustain it. You do not need to express all four qualities at once. A project can move through them in stages, with each theme helping to solve a different kind of problem.',
    depth: 'Imagine developing a new service or learning resource. Initiative identifies a question worth pursuing. Inquiry tests what people actually need. Expression shapes the explanation or experience. Structure makes delivery repeatable. If one part dominates, the work may become rushed, endlessly researched, beautifully presented but unfinished, or organized around a purpose that no longer matters. Balance means noticing which contribution is missing next.',
    support: 'Use your profile as a way to vary your approach, rather than as a set of personality labels. When you feel stuck, ask whether the task needs a decision, a better question, a clearer explanation or a more workable routine. This turns a broad reading into a specific choice without assuming that one number must describe you in every situation.',
    practice: 'Take a current project and write four short lines: what I will start, what I need to learn, what I need to communicate and what will keep it moving. Choose the line with the least clarity. Work on that gap before adding another ambition or redesigning the whole project.',
    prompt: 'Which part of my profile would make the biggest difference to the next step?',
  },
  {
    title: 'Work that uses both mind and voice',
    subtitle: 'Contribution, autonomy and meaningful collaboration',
    anchor: 'Expression 3 + Inquiry 7, supported by 1 and 4',
    opening: 'Your number profile gives particular attention to the meeting of understanding and expression. It can be useful to explore work where something complex must be investigated and then made clear: explaining a product, shaping a learning experience, researching a problem, developing a creative concept or improving how a service is delivered. These are directions for exploration, not a prediction of the profession you should choose.',
    depth: 'The quality of the working environment matters as much as the title. Your birthday 1 theme makes ownership worth considering, while your inner 4 brings attention to expectations and reliable processes. An opportunity may sound exciting yet leave you with responsibility but little authority. Another may feel secure but allow no room to question, improve or create. Look at the actual work and agreements behind the description.',
    support: 'Compare opportunities through concrete questions. Will you have time to understand the problem? Can you contribute ideas in a format that suits you? Is success defined clearly? Who can help when a task exceeds your expertise? Your 7 theme benefits from access to information; your repeated 3 benefits from an audience or collaborator who can respond to what you produce.',
    practice: 'Choose one work direction to test through a small sample, conversation or short project. Identify the skills it uses and the skills you would need to develop. Evaluate the experience by interest, practical constraints and feedback from the work itself. Let the reading suggest questions while evidence guides any major decision.',
    prompt: 'Where can I combine real understanding with a contribution other people can use?',
  },
  {
    title: 'From inspiration to a finished piece',
    subtitle: 'A creative process that leaves room for discovery and completion',
    anchor: 'The repeated 3, with the focus of 7 and steadiness of 4',
    opening: 'With 3 appearing twice, this reading returns to the value of giving ideas an outward form. The challenge worth exploring is not simply how to have more ideas, but how to choose one and let it become complete enough to meet the world. Your 7 can add depth to the concept, and your 4 can provide a container that protects the work from being replaced by the next attractive possibility.',
    depth: 'Separate exploration from evaluation. Early in a project, generating several options can be useful; later, the same freedom can prevent a decision. Likewise, analysis can strengthen a piece after it exists, but may interrupt the first attempt if every sentence or choice must immediately justify itself. These are different working modes. Giving each a place can reduce the feeling that creativity and discipline are competing demands.',
    support: 'Define a modest finish line before expanding the scope. Decide who the piece is for, what one response you hope it makes possible and how much time you can give it. Keep a separate place for ideas that belong to another version. Completion need not mean perfection; it means the present version has fulfilled a clear enough purpose to be shared and evaluated.',
    practice: 'Use three sessions: explore, build and refine. In the first, gather possibilities without committing to all of them. In the second, make one complete small version. In the third, improve it using a limited set of criteria. Share only when appropriate, and use the response to choose the next iteration.',
    prompt: 'What would finished look like if this version only needed to do one thing well?',
  },
  {
    title: 'Decisions with both clarity and room',
    subtitle: 'Move thoughtfully without asking uncertainty to disappear',
    anchor: 'Initiative 1 meets inquiry 7 and inner motivation 4',
    opening: 'Your profile holds three useful approaches to a choice: the 1 asks for a direction, the 7 asks for understanding and the 4 asks what will make it workable. None is sufficient alone. Acting quickly can overlook a practical constraint, while extended analysis can postpone an experience that would provide better information. The aim is to match the amount of preparation to the consequence of the decision.',
    depth: 'For a reversible choice, a small trial may teach more than another round of speculation. For a consequential commitment, careful review and qualified advice may be necessary. Numerology does not establish which option is safe or financially sound. Its role here is narrower: it offers language for noticing whether you are rushing to regain control, searching for impossible certainty or using a plan to support a reasonable next step.',
    support: 'Make the criteria visible before choosing. Separate what is essential from what would merely be pleasant, and include time, resources and the effect on other commitments. Your expressive 3 can help by explaining the choice out loud to someone you trust. If the explanation becomes complicated, look for an assumption that has not yet been tested rather than making the story more persuasive.',
    practice: 'Write down the options, the most important unknown and the cost of waiting. Decide whether the next action should be a trial, a conversation or further review. Set a point at which you will revisit the choice. This creates movement without pretending the future can be made fully predictable.',
    prompt: 'What is the smallest responsible decision I can make with what I know now?',
  },
  {
    title: 'Connection without losing your center',
    subtitle: 'Everyday relationships through the lens of your number profile',
    anchor: 'Warm expression 3 / Personal space 7 / Reliability 4',
    opening: 'Your numbers bring three relationship themes into view: the wish for engaging exchange, the value of space to think and the comfort of dependable behavior. Their combination offers a useful way to consider friendships, family relationships and collaboration as well as romance. You can enjoy a lively connection while still needing quiet intervals and clear expectations about what each person is offering.',
    depth: 'A possible tension is assuming that warmth communicates more agreement than it actually does. An enthusiastic conversation does not automatically settle a plan, and a period of quiet does not necessarily communicate a boundary. Your inner 4 benefits from explicit arrangements, while your 7 benefits from permission to pause. Let people know the practical meaning of your response instead of expecting them to infer it from your tone.',
    support: 'Notice the kind of connection that leaves room for both interest and dependability. Look for reciprocal effort, respectful disagreement and the ability to make ordinary arrangements without repeated guesswork. No number can establish compatibility on its own. Another person becomes known through their choices, how they treat you and how both of you respond when needs differ.',
    practice: 'Choose one relationship where an expectation has remained vague. Clarify a manageable detail: how you will make plans, when you need an answer or what kind of support you can realistically offer. Keep the conversation mutual. This report offers a number-based perspective; your separate love report explores emotional and romantic themes in greater depth.',
    prompt: 'What could I make clearer so that closeness and personal space can coexist?',
  },
  {
    title: 'A rhythm that supports your energy',
    subtitle: 'Personal boundaries, focused attention and sustainable commitments',
    anchor: 'Inner motivation 4 gives expression 3 a dependable home',
    opening: 'A useful everyday application of your profile is to build a rhythm that accommodates both outward expression and private concentration. Your repeated 3 invites participation; the 7 introduces reflection; the 1 brings initiative; and the 4 values continuity. Trying to meet every invitation and pursue every idea can leave these themes competing for the same time. A deliberate rhythm gives each a more realistic place.',
    depth: 'This is not a prescription for a rigid routine or a statement about your health. It is an invitation to observe which conditions help you do meaningful work without making every day a test of willpower. A schedule can contain protected focus, ordinary responsibilities and genuinely uncommitted time. Leaving some space is especially useful when a new idea or another person\'s needs would otherwise displace an existing promise.',
    support: 'Make commitments at the scale you can sustain. Your birthday 1 can help you decide what deserves a clear yes; your 4 can help define its practical limits. Use the 3 theme to communicate those limits directly and the 7 theme to review whether the activity still has meaning. A boundary becomes more useful when it identifies what you can offer, not only what you want to avoid.',
    practice: 'Review the coming week and choose one focus commitment, one useful exchange and one period with no expected output. Remove or renegotiate something that competes with all three. At the end of the week, notice what actually helped. Keep the rhythm adjustable rather than treating one successful week as a permanent formula.',
    prompt: 'Which commitment needs a clearer limit so the rest of my life has more room?',
  },
];

export const NUMEROLOGY_TENSIONS = [
  {title:'Start before you feel fully ready',pair:'1 + 7',body:'Initiative asks for movement; inquiry asks for understanding. When both matter, define the uncertainty that could change your decision. Check that point, then try a limited next step instead of waiting for every question to be settled.',practice:'Try: a small experiment with a clear review point.'},
  {title:'Give freedom a workable container',pair:'3 + 4',body:'Creative expression opens possibilities; dependable structure helps one of them become real. Choose a flexible routine and a narrow finish line. Keep the ideas that do not fit this version for another occasion rather than expanding the task indefinitely.',practice:'Try: one audience, one purpose and one small finished piece.'},
  {title:'Let people see more than the surface',pair:'3 + 7',body:'An engaging outward style can coexist with a thoughtful, private interior. You do not need to perform enthusiasm when you are still considering something. Naming the need for time allows another person to understand your pause without guessing.',practice:'Try: "I am interested, and I would like some time to think before I commit."'},
];

export const NUMEROLOGY_WEEKS = [
  {title:'Week 1 / Notice the real pattern',body:'Choose one situation each day and note whether it asked for initiative, expression, inquiry or structure. Record what you actually did and whether it helped. Use this as observation, not an exercise in making every experience fit the report.',result:'Keep one concrete example of a strength you want to use more deliberately.'},
  {title:'Week 2 / Make one useful thing',body:'Select a small idea and bring it to a complete first version. Give your 7 theme a focused question to investigate, your 3 a clear audience and your 4 a manageable working period. Let your 1 support the decision to begin.',result:'Finish a modest piece you can evaluate through its actual usefulness.'},
  {title:'Week 3 / Clarify an agreement',body:'Choose a work or personal commitment that needs clearer expectations. State what you can offer, what you need and when you can follow through. Listen to the other person\'s position before settling the next step.',result:'Replace one vague expectation with a practical, mutual agreement.'},
  {title:'Week 4 / Keep what earns its place',body:'Review the month. Which idea led to better understanding or action? Which description did not fit? Keep one practice that made a measurable difference to your work or relationships, and release interpretations that do not match your experience.',result:'Choose one sustainable habit for the next month, without adding a new list of demands.'},
];
