/**
 * OWN-8: the app's copy of the bank transfer rule. ONE source: the edge module
 * (supabase/functions/_shared/bankTransferFee.ts) that send-to-bank and the hourly
 * sweep use, so the words never disagree with what the server takes. The server
 * always recomputes the fee from the live balance; this is only for the words.
 */
export {
  BANK_TRANSFER_FEE_CENTS,
  BANK_TRANSFER_FREE_FROM_CENTS,
  bankTransferDollars,
} from "../../supabase/functions/_shared/bankTransferFee";
