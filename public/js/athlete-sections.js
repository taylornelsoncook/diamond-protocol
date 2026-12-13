// Diamond Protocol-Athlete: the one app for athletes and families (owner, December 13: "the athlete app/family portal
// need to be the same thing now. there should only be 2 versions. Diamond Protocol-Coach, Diamond Protocol-Athlete").
// Everyone who signs in at /client (a parent, an athlete with their own email, or both) and the athlete's private link
// (/app?token=) sees the same sections, in this order, under the same names. A parent also gets Overview first and
// For parents last on the strip, and Book, Programs and Family (cards, payments, waivers) on the bottom bar: those stay
// a parent's (an athlete signed in alone never sees money, cards or the waiver).
export const ATHLETE_APP = 'Diamond Protocol-Athlete';
export const COACH_APP = 'Diamond Protocol-Coach';
export const SECTIONS = [['workout', 'Workout'], ['team', 'Team'], ['sprint', 'Mobile Coach'], ['accountability', 'Accountability'], ['performance', 'Performance'], ['education', 'Education'], ['profile', 'Profile']];
export const SECTION_KEYS = SECTIONS.map(([k]) => k);
// The sections the app page draws itself (everything else is the shared engage view: Accountability, Performance, Education).
export const APP_FRAME_SECTIONS = ['workout', 'team', 'sprint', 'profile'];
