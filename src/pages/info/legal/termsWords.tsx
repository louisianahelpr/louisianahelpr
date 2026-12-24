/**
 * The Terms "Words we use" row (FTU-0944, FTU-0945, FTU-1547; 2026-12-24): who the company is, how to reach it, and the
 * words the rest of the page leans on. "Helpr" is a person who does jobs; the company is always "Louisiana Helpr".
 * A JSX value in its own file for the same reasons as termsGiftCards.tsx. Guard: src/test/legalWords1224.test.tsx.
 */
export const TERMS_WORDS_BODY = (
  <>
    <p><strong className="text-foreground">Louisiana Helpr, we, us:</strong> the company that runs this website and app. Its legal name is Helpr LLC, in Delcambre, Louisiana. Email us at <a className="underline text-foreground hover:text-primary" href="mailto:admin@louisianahelpr.com">admin@louisianahelpr.com</a>.</p>
    <p><strong className="text-foreground">Helpr:</strong> a person who does jobs.</p>
    <p><strong className="text-foreground">Poster:</strong> a person who posts a job and pays for it.</p>
    <p><strong className="text-foreground">Declutter:</strong> the part of the app where people buy and sell used things from home.</p>
    <p><strong className="text-foreground">Escrow, or held money:</strong> we keep the payment until it is time to pay the Helpr or send it back.</p>
    <p><strong className="text-foreground">Payout:</strong> money we send to a Helpr or a seller.</p>
  </>
);
