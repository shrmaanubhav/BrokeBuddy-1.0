/**
 * Whether to open the Bank SMS import screen by itself now: once, for an
 * account just created on this phone, after its passcode is set (nothing
 * covers the app), on phones that can read SMS.
 */
export const shouldShowSmsIntro = ({ pending, cover, supported }) => Boolean(pending && supported && cover === null);
