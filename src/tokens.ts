/** Tokens a text is about, rounded up: some 3 characters each. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 3);
