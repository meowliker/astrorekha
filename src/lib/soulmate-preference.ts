// Both storefronts save the confirmed portrait subject. A gift recipient can
// differ from the buyer, so ask about the person the reading is for.
export function preferenceConfirmation(selected: string) {
  if (selected === "I like men") return "Let me make sure I have that right: you’d like your sketch to show a MAN?";
  if (selected === "I like women") return "Let me make sure I have that right: you’d like your sketch to show a WOMAN?";
  return "You’re open to either. Who is this reading for? Choose below to confirm who will appear in the portrait.";
}

export function preferenceOptions(selected: string | undefined) {
  const man = { value: "I like men", label: selected === "I like men" ? "Yes, a man" : "No, I meant a man" };
  const woman = { value: "I like women", label: selected === "I like women" ? "Yes, a woman" : "No, I meant a woman" };
  if (selected === "I like men") return [man, woman];
  if (selected === "I like women") return [woman, man];
  return [
    { value: "I like women", label: "For a man — draw a woman" },
    { value: "I like men", label: "For a woman — draw a man" },
    { value: "I’m open to both", label: "Prefer not to say — draw either" },
  ];
}

export function preferenceReply(selected: string, confirmed: string) {
  // Earlier orders saved only the portrait choice. On resume, echo that
  // choice without attributing a recipient gender to those customers.
  if (selected === "I’m open to both") {
    if (confirmed === "I like women") return "Draw a woman.";
    if (confirmed === "I like men") return "Draw a man.";
    return "Either portrait is fine.";
  }
  return preferenceOptions(selected).find(option => option.value === confirmed)?.label || confirmed;
}
