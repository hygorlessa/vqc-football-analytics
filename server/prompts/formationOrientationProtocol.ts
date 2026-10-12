/**
 * Common offense-relative visual orientation rules used by independent VQC agents.
 * The visual evidence, not the prompt or any coach benchmark, determines an AI prediction.
 */
export const FORMATION_ORIENTATION_PROTOCOL = `OFFENSE-RELATIVE FORMATION ORIENTATION PROTOCOL
A. Establish which team has the ball; identify the center/OL, the QB/backfield behind the OL, and the defense across the line of scrimmage. Determine which direction the offense faces, citing visible frames.
B. Imagine standing behind the offensive line looking toward the opponent end zone. OFFENSE-LEFT is your left hand; OFFENSE-RIGHT is your right hand. Screen-left/right, near/far sideline and field/boundary must NOT replace offense-relative left/right.
C. Re-evaluate this direction on every snap and camera view, including sideline, endzone, reversed or mirrored footage. Never assume that an image X-coordinate defines the offense-relative side.
D. Count eligible formation threats AT CONFIRMED T=0 on each side of center. Separately note attached/wing eligibles and backs remaining behind the line; never count the center/QB as eligible receiver threats.
E. Derive left/right counts before choosing 3X1, 1X3, 2X2, TRIPS LEFT or TRIPS RIGHT. Check that atSnapDistribution, eligibleLeft, eligibleRight, tripsSide and the textual observation agree with each other.
F. If direction, eligibility or side cannot be established from real evidence, output UNKNOWN/null and explain the limitation. Do NOT copy numbers, orientation, side, or labels from output-format examples: they define only the expected data structure.`;
