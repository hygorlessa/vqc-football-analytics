/**
 * Common offense-relative visual orientation rules used by independent VQC agents.
 * The visual evidence, not the prompt or any coach benchmark, determines an AI prediction.
 */
export const FORMATION_ORIENTATION_PROTOCOL = `OFFENSE-RELATIVE FORMATION ORIENTATION PROTOCOL
A. Establish which team has the ball; identify the center/OL, the QB/backfield behind the OL, and the defense across the line of scrimmage. Determine which direction the offense faces, citing visible frames.
A1. Before assigning roles, separate the two teams by visible jersey evidence. Count only on-field players of the offensive team in the offensive census. A defender near a tackle or slot is not an offensive receiver. Exclude officials and sideline personnel. Scan both sides all the way to the sidelines for wide receivers before deciding the distribution. Never substitute an opponent for a missed receiver to satisfy an expected total.
B. Imagine standing behind the offensive line looking toward the opponent end zone. OFFENSE-LEFT is your left hand; OFFENSE-RIGHT is your right hand. Screen-left/right, near/far sideline and field/boundary must NOT replace offense-relative left/right.
C. Re-evaluate this direction on every snap and camera view, including sideline, endzone, reversed or mirrored footage. Never assume that an image X-coordinate defines the offense-relative side.
D. Count eligible formation threats AT CONFIRMED T=0 on each side of center. Separately count non-QB eligibles actually remaining in the backfield; never substitute the RB digit from personnel. An attached eligible TE or flexed RB counts on the side where aligned.
D1. Cite the SNAP frame or the nearest supporting PRE-SNAP frame for this count. Post-snap routes and releases cannot serve as the sole evidence for an AT_SNAP formation. A visible player's role and alignment can be counted even when the feet cannot be localized; imagePoint is optional and must not control the categorical count.
E. Account for the five non-QB skill eligibles exactly once: left + right + backfield must equal five. Then derive the exact distribution, including 3X1/1X3, two-back 3X0/0X3, or 2X2, before naming TRIPS LEFT/RIGHT. Check that distribution, side counts, backfield count, tripsSide and textual observation agree.
F. If direction, eligibility or side cannot be established from real evidence, output UNKNOWN/null and explain the limitation. Do NOT copy numbers, orientation, side, or labels from output-format examples: they define only the expected data structure.`;
