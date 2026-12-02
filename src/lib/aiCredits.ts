import { supabase } from './supabase';

export type AiCreditSnapshot = {
  remaining: number;
  granted: number;
  periodOpen: boolean;
};

const LOW_CREDIT_THRESHOLD = 5;

export const AI_CREDIT_EXHAUSTED_MESSAGE =
  'Your AI credits for this billing period have expired (0 remaining). Top up your AI plan or wait for the next period.';

export const aiCreditLowMessage = (remaining: number, granted: number) =>
  `Your AI credits are about to expire: only ${remaining} of ${granted} left this period. Top up soon to avoid interruption.`;

export async function fetchAiCreditSnapshot(designerId: string): Promise<AiCreditSnapshot> {
  const { data: period, error } = await supabase
    .from('ai_credit_periods')
    .select('credits_granted, credits_reserved, credits_consumed, credits_refunded, period_end')
    .eq('designer_id', designerId)
    .order('period_start', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;

  const periodOpen = period?.period_end ? new Date(period.period_end).getTime() > Date.now() : false;
  const granted = Number(period?.credits_granted) || 0;
  const consumed = Number(period?.credits_consumed) || 0;
  const reserved = Number(period?.credits_reserved) || 0;
  const refunded = Number(period?.credits_refunded) || 0;
  const remaining = periodOpen
    ? Math.max(0, granted - consumed - reserved + refunded)
    : 0;

  return { remaining, granted, periodOpen };
}

/** Returns an exhausted/low message for this attempt, or null when credits are healthy. */
export function aiCreditAttemptNotice(snapshot: AiCreditSnapshot): {
  level: 'exhausted' | 'low' | null;
  message: string | null;
} {
  if (snapshot.remaining < 1) {
    return { level: 'exhausted', message: AI_CREDIT_EXHAUSTED_MESSAGE };
  }
  if (snapshot.remaining < LOW_CREDIT_THRESHOLD) {
    return { level: 'low', message: aiCreditLowMessage(snapshot.remaining, snapshot.granted) };
  }
  return { level: null, message: null };
}

export async function assertAiCreditsForAttempt(designerId: string): Promise<{
  snapshot: AiCreditSnapshot;
  notice: ReturnType<typeof aiCreditAttemptNotice>;
}> {
  const snapshot = await fetchAiCreditSnapshot(designerId);
  return { snapshot, notice: aiCreditAttemptNotice(snapshot) };
}
