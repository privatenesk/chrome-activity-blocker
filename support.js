// Kurze Impulse für den Moment, in dem ein geblocktes Muster wieder auftaucht.
// Ton: konkret, körpernah, ohne Scham. Ein Satz zum Festhalten plus eine machbare Handlung.
window.AUDHD_SUPPORT = [
  {
    quote: "Ein kleiner Kreis, den ich schließe, zählt mehr als alles, was noch offen ist.",
    method: "Steh auf. Spür beide Füße. Nenn innerlich eine Sache, die heute schon erledigt ist, egal wie klein. Bleib drei Atemzüge bei diesem erledigten Kreis, bevor du irgendetwas anderes tust.",
    reasons: ["overwhelm", "autopilot"]
  },
  {
    quote: "Der Drang ist ein Signal. Er ist kein Befehl.",
    method: "Sag leise: „Da ist der Drang.“ Leg eine Hand auf die Brust oder den Tisch. Zähl fünf Dinge, die du siehst. Erst danach entscheidest du, was als Nächstes kommt.",
    reasons: ["autopilot", "intentional"]
  },
  {
    quote: "Du musst das Muster nicht gewinnen. Du musst nur die nächsten zwei Minuten anders machen.",
    method: "Stell einen Timer auf zwei Minuten. In der Zeit: Wasser holen, Fenster öffnen oder einmal den Raum wechseln. Die Seite bleibt zu. Nach zwei Minuten darfst du neu wählen.",
    reasons: ["overwhelm", "boredom", "break"]
  },
  {
    quote: "Unterbrechung ist schon ein Erfolg, auch wenn der Kopf noch zieht.",
    method: "Atme vier Zähler ein und sechs Zähler aus. Mach das dreimal. Beim Ausatmen die Schultern sinken lassen. Der Körper darf langsamer sein als der Impuls.",
    reasons: ["autopilot", "overwhelm"]
  },
  {
    quote: "Was du jetzt brauchst, ist oft Reibung, nicht noch mehr Bildschirm.",
    method: "Nimm einen Gegenstand in die Hand, der nicht das Handy und nicht die Maus ist. Beschreib ihn in einem Satz: Temperatur, Gewicht, Oberfläche. Bleib 20 Sekunden dabei.",
    reasons: ["boredom", "autopilot"]
  },
  {
    quote: "Ein Muster bricht nicht durch Härte. Es bricht durch einen anderen nächsten Schritt.",
    method: "Schreib oder sag den nächsten kleinsten Schritt, der nichts mit dieser Seite zu tun hat. Nur einen. Zum Beispiel: Nachricht beantworten, Tasse spülen, eine Zeile Code lesen.",
    reasons: ["overwhelm", "intentional"]
  },
  {
    quote: "Du bist nicht zu spät und nicht falsch, weil der Impuls wieder da ist.",
    method: "Wenn Scham kommt, nimm sie wahr und geh zurück zum Körper. Füße, Atem, ein Schluck Wasser. Dann eine Handlung, die in unter einer Minute fertig ist.",
    reasons: ["autopilot", "overwhelm", "break"]
  },
  {
    quote: "Aufmerksamkeit folgt dem, was leicht erreichbar ist. Mach den alten Weg kurz unbequem.",
    method: "Schließ den Tab nicht nur im Kopf. Lass diese Seite stehen. Leg die Hände in den Schoß und warte zehn Sekunden, ohne zu klicken. Danach eine andere, vorher festgelegte Seite öffnen oder den Rechner zuklappen.",
    reasons: ["autopilot", "boredom"]
  },
  {
    quote: "Zu viel ist zu viel. Weniger Reiz ist jetzt eine echte Lösung.",
    method: "Nimm einen Reiz weg: Bildschirm dunkler, Ton aus, Kopfhörer auf oder Licht dimmen. Nur einen. Danach musst du nichts sofort entscheiden.",
    reasons: ["sensory"]
  },
  {
    quote: "Bewegung, die dir guttut, darf sein. Wippen, drücken, summen.",
    method: "Mach eine Minute lang das, was dich reguliert: wippen, etwas Festes drücken, eine Decke umlegen oder die Augen schließen.",
    reasons: ["sensory", "overwhelm"]
  },
  {
    quote: "Wechseln kostet Kraft. Du darfst dafür eine Brücke bauen.",
    method: "Sag, was gerade endet, und sag, was als Nächstes kommt. Dann nur den ersten Handgriff: Datei öffnen, Stift nehmen, hinsetzen.",
    reasons: ["transition"]
  }
];

window.AUDHD_REASON_HELP = {
  autopilot: "Passiert. Kurz Füße spüren, dann zurück zur vorherigen Seite.",
  overwhelm: "Die Aufgabe fühlt sich gerade groß an. Nur der nächste kleine Schritt, 2 Minuten.",
  sensory: "Gerade ist es zu laut, zu hell oder zu viel. Erst einen Reiz wegnehmen, dann weitersehen.",
  transition: "Umschalten ist schwer. Nur der erste Handgriff zählt, der Rest kommt danach.",
  boredom: "Dein Kopf sucht Reiz. 2-Min-Reset mit Bewegung oder Musik?",
  break: "Pause ist okay. Timer-Pass mit klarem Ende?",
  intentional: "Alles klar, dann bewusst: Timer-Pass starten."
};

window.supportForReason = function supportForReason(reason, fallbackIndex = 0) {
  const items = window.AUDHD_SUPPORT || [];
  const matched = items.filter((item) => (item.reasons || []).includes(reason));
  if (matched.length) return matched[fallbackIndex % matched.length];
  return items[fallbackIndex % Math.max(items.length, 1)] || null;
};
