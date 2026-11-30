/**
 * 11-player tackle coaching reference. Source-specific paraphrases only;
 * no third-party diagrams, media, transcripts or team playbooks are bundled.
 * No source is evidence of the opponent's current play, call or player identity.
 */
export const TACKLE11_REFERENCE_VERSION = 'VQC-TACKLE11-ROUTES-AND-COVERAGE-01';
export const TACKLE11_SOURCES = [
  { id:'FBU_WR_TREE', url:'https://footballuniversity.org/wp-content/uploads/2020/06/FBU-High-School-WR.pdf', title:'Football University: High School Wide Receiver Route Tree', scope:'11v11 high-school route-tree convention; source-specific numbers and depths' },
  { id:'USA_SLUGGO', url:'https://blogs.usafootball.com/blog/6248/see-how-the-sluggo-win-concept-works-at-the-college-and-pro-football-levels', title:'USA Football: Sluggo-Win', scope:'college/pro passing concept and double-move example' },
  { id:'USA_OUT_UP', url:'https://blogs.usafootball.com/blog/7463/the-middle-eight', title:'USA Football: The Middle Eight', scope:'NFL play analysis with out-and-up example' },
  { id:'USA_TRIPS_STACK', url:'https://blogs.usafootball.com/blog/6261/how-the-dallas-cowboys-utilize-their-trips-2-man-stack-formation-in-the-passing-game', title:'USA Football: Dallas Trips Two-Man Stack', scope:'NFL formation and whip/curl examples' },
  { id:'USA_MESH_11', url:'https://blogs.usafootball.com/blog/7735/play-of-the-day-mesh-from-north-central-college', title:'USA Football: North Central Mesh', scope:'college 11-player route-combination example' },
  { id:'USA_POST_WHEEL', url:'https://blogs.usafootball.com/blog/7594/how-andy-reid-is-stressing-defenses-with-a-4-strong-passing-concept', title:'USA Football: Post-Wheel Flood and Four Strong', scope:'NFL passing concept and defensive matchup examples' },
  { id:'USA_TRIPS_COVERAGE', url:'https://blogs.usafootball.com/blog/7803/defending-3x1-formations-with-jeremy-pruitt', title:'USA Football: Defending 3x1 with Jeremy Pruitt', scope:'college quarters/man-match calls; coach-specific terminology' },
  { id:'USA_QUARTERS_MATCH', url:'https://blogs.usafootball.com/blog/7382/college-coach-details-quarters-coverage', title:'USA Football: College Coach Details Quarters Coverage', scope:'college coverage principles and coach-specific tags' },
  { id:'USA_RIP_LIZ', url:'https://blogs.usafootball.com/blog/7272/high-school-coordinator-explains-the-details-of-rip-liz-coverage', title:'USA Football: Rip/Liz Coverage', scope:'high-school 11-player Cover 3 match illustration' },
  { id:'USA_DOUBLE_MUG', url:'https://blogs.usafootball.com/blog/6893/using-double-mug-pressure-to-create-strategic-advantages', title:'USA Football: Double Mug Pressure', scope:'11-player defensive pressure illustrations' },
  { id:'USA_SIM_PRESSURE', url:'https://blogs.usafootball.com/blog/7377/fire-3-simulated-pressure', title:'USA Football: Fire 3 Simulated Pressure', scope:'11-player simulated pressure and coverage variants' },
  { id:'USA_SNIFFER_TAGS', url:'https://blogs.usafootball.com/blog/7265/learn-how-to-add-tags-to-your-sniffer-in-your-offense', title:'USA Football: Sniffer Tags', scope:'college/pro-style 11-player split, slice, arc and run-pass examples' },
] as const;

export const VQC_TACKLE11_REFERENCE = `
11-PLAYER TACKLE REFERENCE — ROUTES, PASS CONCEPTS, COVERAGE AND PRESSURE

PROVENANCE AND VISUAL LIMITS
- These public coaching examples describe particular installations. They are not a team's secret play call, proof of an opponent's action, labels for current film, or an accuracy benchmark.
- Source-specific route numbering, terminology, landmarks, coverage rules, reads, splits, tempo and depth are not universal. Preserve uncertainty and do not transfer named calls without team-specific evidence.
- Track the same player across visible chronological frames; separate observed path segments, inferred route and full multi-player concept. Without enough field of view, frames, reliable identity, camera correction or calibration, preserve partial observations and UNKNOWN. Do not infer route depth in yards from an uncalibrated image.

RECEIVER ROUTE TREE — SOURCE-SPECIFIC NUMBER EXAMPLE [FBU_WR_TREE]
- The Football University high-school WR tree lists 1 hitch, 2 slant, 3 out, 4 curl, 5 comeback, 6 dig, 8 post, and 9 go. In that source, 7 is post-corner for an outside WR and corner for an inside/slot receiver. These numbers are FBU's convention only; other teams use different trees. Never decode a numeric call without its own playbook.
- Distinguish a hitch or curl returning toward the passer, comeback breaking toward the near sideline, out breaking outward, dig/in breaking inward, post breaking toward the middle, corner/flag breaking outward toward the deep corner, and go/fade continuing vertically. Slant is a quick inward-breaking path. Landmarks and depths vary.
- Receiver numbering #1/#2/#3 describes position in a side's distribution in common coaching notation, not the jersey number, route-tree number or a permanent player position. Define the relevant side and count from outside in if that source uses it.
- Individual options/choice routes and route adjustments depend on defender leverage and coach rules; the observed endpoint alone does not establish the intended adjustment. A route may be obstructed or truncated before its break.

DOUBLE MOVES AND RELEASES [FBU_WR_TREE, USA_SLUGGO, USA_OUT_UP, USA_TRIPS_STACK]
- SLUGGO / SLANT-AND-GO: an inside slant-like action followed by a vertical continuation. HITCH-AND-GO: a hitch-like action followed by a vertical continuation. OUT-AND-UP: an outside-breaking action followed by vertical continuation. POST-CORNER: an initial post-oriented action followed by a cornerward break. WHIP / RETURN: an inside action followed by a reversal outward; not all reversals are vertical double moves.
- Require the same visible player, both phases in chronological order, enough frames and camera/identity continuity. A single stutter, incomplete route, body fake or camera pan is not proof of a double move. When only one phase is visible, report that segment and an alternative rather than a confident route name.
- SLUGGO-WIN is an example of a multi-player passing concept that includes a sluggo; it is not interchangeable with the individual sluggo route. QB pump, throw target, catch and route concept are separate observations.

PASS CONCEPTS AND CONTEXT [USA_MESH_11, USA_TRIPS_STACK, USA_POST_WHEEL]
- MESH describes related shallow crossers; a cited college installation also combines other routes. SMASH uses a short and a deeper outside-breaking threat on a side. FLOOD/SAIL creates multiple levels toward a side. Require the relevant route relationships and temporal overlap; don't claim a whole concept from a single receiver.
- ALL CURL may distribute multiple curl threats; a two-man stack can be a presentation within a trips set. Do not confuse a stack alignment with a passing concept or infer an exact call from the formation alone.
- POST-WHEEL FLOOD in the cited NFL example combines post, wheel and other same-side threats. FOUR STRONG / LOAD in that article describes four threats on one side; the exact route combination and team terminology may vary. A wheel route alone is not proof of post-wheel flood.
- Motion, protection, play action, RPO, route concept, target and outcome are independent attributes. A fake or shared stem can lead to different plays. An RPO needs evidence of a run/pass option or an independently supported designation, not only a handoff fake or a passing result. [USA_SNIFFER_TAGS]

DEFENSIVE COVERAGE AND MATCH [USA_TRIPS_COVERAGE, USA_QUARTERS_MATCH, USA_RIP_LIZ, USA_POST_WHEEL]
- Shell is a pre-snap presentation, not proof of post-snap coverage. Track defenders with receiver distributions and safety rotation after snap; distinguish person-following behavior, zone landmarks and route-triggered matching. Partial field of view can leave coverage UNKNOWN.
- In one coaching framework, COVER 7 describes man-match quarters and includes tags such as Cone/Stump; another team may use the same names differently. A single two-high picture cannot establish those tags or specific individual rules.
- RIP/LIZ is presented in the cited example as Cover 3 match, with assignments responding to receiver releases. Do not claim a match rule from three deep defenders alone. SOLO/POACH can describe backside-safety reactions to #3; verify the actual reaction and account for team-specific terminology.
- Quarters, Palms/2-read, Cover 6/quarter-quarter-half, Cover 3 match and man-free are coverage hypotheses at different levels of specificity. Do not treat shared two-high shells or a single completed pass as proof; use post-snap roles and suitable alternatives.

FRONTS, PRESSURE AND BLITZ [USA_DOUBLE_MUG, USA_SIM_PRESSURE]
- A double A-gap mug is a pre-snap presentation of potential inside pressure. It does not prove either player rushes, that six rushers are sent, or the coverage behind it. Count actual post-snap rushers and track drops separately.
- Simulated pressure exchanges a nontraditional rusher with a dropping traditional rusher in the cited illustrations, typically retaining a four-player rush. Fire-zone examples commonly use more rushers with zone behind them. Labels vary by staff; a specific coverage is not implied solely by the pressure name.
- Distinguish show/mug, rush path, stunt, drop, pressure outcome and coverage. Require evidence for each attribute and leave it UNKNOWN if off-screen. Do not infer the offense's blocking assignment or QB read as fact from outcome.
`;
