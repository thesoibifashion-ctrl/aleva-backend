import { randomBytes, createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "../database/pool.js";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";
import type { SharedServiceType } from "../types/shared-service.types.js";
import { enqueueStudioCalendarSync } from "../repositories/studio-integrations.repository.js";
import {
  fromMinorUnits,
  toMinorUnits,
} from "../utils/studio-booking-finance.js";

export function calculateReferralRewardAmount(
  qualifyingAmount: number,
  rewardType: "percentage" | "fixed",
  rewardValue: number,
): number {
  if (
    !Number.isFinite(qualifyingAmount) ||
    qualifyingAmount < 0 ||
    !Number.isFinite(rewardValue) ||
    rewardValue <= 0
  )
    throw AppError.badRequest("Invalid referral reward calculation");
  return rewardType === "percentage"
    ? fromMinorUnits(
        Math.round((toMinorUnits(qualifyingAmount) * rewardValue) / 100),
      )
    : fromMinorUnits(toMinorUnits(rewardValue));
}
export function isReferralBookingEligible(input: {
  status: string;
  isTest: boolean;
  total: number;
  paid: number;
}): boolean {
  return (
    !input.isTest &&
    input.status === "completed" &&
    Number.isFinite(input.total) &&
    Number.isFinite(input.paid) &&
    toMinorUnits(input.paid) >= toMinorUnits(input.total)
  );
}

export async function ensureReferralCode(profileId: string): Promise<string> {
  for (;;) {
    const candidate = randomBytes(8).toString("hex").toUpperCase();
    let result: { rows: Array<{ referral_code: string }> };
    try {
      result = await pool.query<{ referral_code: string }>(
        `UPDATE profiles SET referral_code=COALESCE(referral_code,$2)
        WHERE id=$1 RETURNING referral_code`,
        [profileId, candidate],
      );
    } catch (error) {
      const databaseError = error as { code?: string; constraint?: string };
      if (databaseError.code === "23505" && databaseError.constraint === "profiles_referral_code_unique") continue;
      console.error("[referrals] Referral code allocation database error", { profileId, error });
      throw error;
    }
    if (!result.rows[0]) throw AppError.notFound("Profile not found");
    return result.rows[0].referral_code;
  }
}

export async function attributeReferral(
  customerId: string,
  code?: string | null,
): Promise<void> {
  if (!code) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const referred = await client.query(
      "SELECT id FROM profiles WHERE id=$1 AND role='customer' FOR UPDATE",
      [customerId],
    );
    if (!referred.rows[0]) {
      await client.query("COMMIT");
      return;
    }
    const existing = await client.query(
      "SELECT id FROM customer_referrals WHERE referred_id=$1",
      [customerId],
    );
    if (existing.rows[0]) {
      await client.query("COMMIT");
      return;
    }
    const settings = await client.query(
      "SELECT attribution_enabled, attribution_duration_days FROM referral_program_settings WHERE singleton=true",
    );
    const config = settings.rows[0] as
      | {
          attribution_enabled: boolean;
          attribution_duration_days: number | null;
        }
      | undefined;
    if (!config?.attribution_enabled) {
      await client.query("COMMIT");
      return;
    }
    const referrer = await client.query(
      "SELECT id FROM profiles WHERE referral_code=upper($1) AND is_active=true",
      [code.trim()],
    );
    const referrerId = (referrer.rows[0] as { id: string } | undefined)?.id;
    if (!referrerId || referrerId === customerId) {
      await client.query("COMMIT");
      return;
    }
    await client.query(
      `INSERT INTO customer_referrals(referrer_id,referred_id,referral_code,attribution_expires_at)
      VALUES($1,$2,upper($3),CASE WHEN $4::int IS NULL THEN NULL ELSE now()+($4::int * interval '1 day') END) ON CONFLICT(referred_id) DO NOTHING`,
      [referrerId, customerId, code.trim(), config.attribution_duration_days],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function createGoogleReferralState(
  state: string,
  code?: string,
): Promise<void> {
  if (!code) return;
  await pool.query("DELETE FROM referral_oauth_states WHERE expires_at<now()");
  await pool.query(
    "INSERT INTO referral_oauth_states(state_hash,referral_code,expires_at) VALUES($1,$2,now()+interval '10 minutes')",
    [createHash("sha256").update(state).digest("hex"), code.trim()],
  );
}
export async function consumeGoogleReferralState(
  state: string,
): Promise<string | null> {
  const result = await pool.query(
    "DELETE FROM referral_oauth_states WHERE state_hash=$1 AND expires_at>now() RETURNING referral_code",
    [createHash("sha256").update(state).digest("hex")],
  );
  return (
    (result.rows[0] as { referral_code: string } | undefined)?.referral_code ??
    null
  );
}

export async function referralOverview(customerId: string) {
  await expireRewards(customerId);
  const code = await ensureReferralCode(customerId);
  const result = await pool.query(
    `SELECT (SELECT count(*)::int FROM customer_referrals WHERE referrer_id=$1) AS referrals,
    (SELECT count(*)::int FROM customer_referrals WHERE referrer_id=$1) AS registered,
    (SELECT count(*)::int FROM referral_rewards WHERE referrer_id=$1 AND status='pending') AS pending,
    (SELECT COALESCE(sum(t.amount),0) FROM reward_transactions t JOIN referral_rewards rw ON rw.id=t.reward_id WHERE rw.referrer_id=$1 AND t.transaction_type='grant') AS granted,
    (SELECT COALESCE(sum(remaining_amount),0) FROM referral_rewards WHERE referrer_id=$1 AND status='granted' AND (expires_at IS NULL OR expires_at>now())) AS available,
    (SELECT COALESCE(sum(amount),0) FROM reward_transactions WHERE customer_id=$1 AND transaction_type='redemption') AS redeemed`,
    [customerId],
  );
  const row = result.rows[0] as {
    referrals: number;
    registered: number;
    pending: number;
    granted: number;
    available: number;
    redeemed: number;
  };
  return {
    referralCode: code,
    referralLink: `${env.liveUrl.replace(/\/+$/, '')}/?ref=${encodeURIComponent(code)}`,
    totalReferredCustomers: Number(row.referrals),
    registeredReferredCustomers: Number(row.registered),
    pendingRewards: Number(row.pending),
    totalRewardsGranted: Number(row.granted),
    availableRewardBalance: Number(row.available),
    totalRewardsRedeemed: Number(row.redeemed),
  };
}

export async function customerReferralData(customerId: string) {
  await expireRewards(customerId);
  const referrals = await pool.query(
    `SELECT r.id, r.attributed_at, r.attribution_expires_at,
    p.full_name AS customer_name,
    CASE WHEN EXISTS(SELECT 1 FROM referral_rewards rw WHERE rw.referral_id=r.id AND rw.granted_at IS NOT NULL) THEN 'rewarded'
      WHEN r.attribution_expires_at IS NOT NULL AND r.attribution_expires_at<=now() THEN 'expired' ELSE 'registered' END AS status
    FROM customer_referrals r JOIN profiles p ON p.id=r.referred_id WHERE r.referrer_id=$1 ORDER BY r.created_at DESC`,
    [customerId],
  );
  const rewards = await pool.query(
    `SELECT id,booking_type,studio_booking_id,shared_service_booking_id,status,
    qualifying_amount,amount,remaining_amount,granted_at,expires_at,revocation_reason,created_at
    FROM referral_rewards WHERE referrer_id=$1 ORDER BY created_at DESC`,
    [customerId],
  );
  const transactions = await pool.query(
    `SELECT t.id,t.reward_id,t.transaction_type,t.amount,t.reason,t.created_at,
    t.studio_payment_id,t.shared_service_payment_id,rw.booking_type,rw.studio_booking_id,rw.shared_service_booking_id
    FROM reward_transactions t JOIN referral_rewards rw ON rw.id=t.reward_id WHERE t.customer_id=$1 ORDER BY t.created_at DESC`,
    [customerId],
  );
  return {
    referrals: referrals.rows,
    rewards: rewards.rows,
    transactions: transactions.rows,
  };
}

export async function getRewardSettings() {
  const result = await pool.query(
    "SELECT * FROM referral_program_settings WHERE singleton=true",
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row
    ? {
        attributionEnabled: row["attribution_enabled"],
        attributionDurationDays: row["attribution_duration_days"],
        rewardType: row["reward_type"],
        rewardValue: Number(row["reward_value"]),
        rewardExpiryDays: row["reward_expiry_days"],
        updatedBy: row["updated_by"],
        updatedAt: row["updated_at"],
      }
    : null;
}
export async function updateRewardSettings(
  input: {
    attributionEnabled: boolean;
    attributionDurationDays: number | null;
    rewardType: "percentage" | "fixed";
    rewardValue: number;
    rewardExpiryDays: number | null;
  },
  actorId: string,
) {
  if (
    input.rewardValue <= 0 ||
    (input.rewardType === "percentage" && input.rewardValue > 100) ||
    (input.attributionDurationDays !== null &&
      input.attributionDurationDays < 1) ||
    (input.rewardExpiryDays !== null && input.rewardExpiryDays < 1)
  )
    throw AppError.badRequest("Invalid referral program settings");
  const result = await pool.query(
    `UPDATE referral_program_settings SET attribution_enabled=$1,attribution_duration_days=$2,
    reward_type=$3,reward_value=$4,reward_expiry_days=$5,updated_by=$6 WHERE singleton=true RETURNING *`,
    [
      input.attributionEnabled,
      input.attributionDurationDays,
      input.rewardType,
      input.rewardValue,
      input.rewardExpiryDays,
      actorId,
    ],
  );
  return getRewardSettings();
}

export async function listAdminReferrals() {
  await expireRewards();
  const result =
    await pool.query(`SELECT r.*,rp.full_name AS referrer_name,cp.full_name AS referred_name,
    rw.id AS reward_id,rw.status AS reward_status,rw.amount AS reward_amount,rw.booking_type,rw.studio_booking_id,rw.shared_service_booking_id
    FROM customer_referrals r JOIN profiles rp ON rp.id=r.referrer_id JOIN profiles cp ON cp.id=r.referred_id
    LEFT JOIN referral_rewards rw ON rw.referral_id=r.id ORDER BY r.created_at DESC`);
  return result.rows;
}
export async function listAdminRewards() {
  await expireRewards();
  const result =
    await pool.query(`SELECT rw.*,rp.full_name AS referrer_name,cp.full_name AS referred_name,
   sb.booking_reference AS studio_booking_reference,sv.booking_reference AS shared_booking_reference
   FROM referral_rewards rw JOIN profiles rp ON rp.id=rw.referrer_id JOIN profiles cp ON cp.id=rw.referred_id
   LEFT JOIN studio_bookings sb ON sb.id=rw.studio_booking_id LEFT JOIN service_bookings sv ON sv.id=rw.shared_service_booking_id
   ORDER BY rw.created_at DESC`);
  return result.rows;
}
async function expireRewards(customerId?: string) {
  await tx(async (client) => {
    const expired = await client.query(
      `UPDATE referral_rewards SET status='expired',remaining_amount=0
   WHERE status='granted' AND expires_at<=now() ${customerId ? "AND referrer_id=$1" : ""} RETURNING id,referrer_id,remaining_amount`,
      customerId ? [customerId] : [],
    );
    for (const row of expired.rows as {
      id: string;
      referrer_id: string;
      remaining_amount: number;
    }[]) {
      if (Number(row.remaining_amount) > 0)
        await client.query(
          "INSERT INTO reward_transactions(reward_id,customer_id,transaction_type,amount,reason) VALUES($1,$2,'expiry',$3,'Reward expired')",
          [row.id, row.referrer_id, row.remaining_amount],
        );
    }
  });
}
export async function revokeReferralReward(
  rewardId: string,
  adminId: string,
  reason: string,
) {
  if (!reason.trim())
    throw AppError.badRequest("A revocation reason is required");
  return tx(async (client) => {
    const found = await client.query(
      "SELECT * FROM referral_rewards WHERE id=$1 FOR UPDATE",
      [rewardId],
    );
    const reward = found.rows[0] as Record<string, unknown> | undefined;
    if (!reward) throw AppError.notFound("Referral reward not found");
    if (reward["status"] !== "granted")
      throw AppError.conflict("Only granted rewards can be revoked");
    await client.query(
      "UPDATE referral_rewards SET status='revoked',remaining_amount=0,revoked_at=now(),revoked_by=$2,revocation_reason=$3 WHERE id=$1",
      [rewardId, adminId, reason.trim()],
    );
    if (Number(reward["remaining_amount"]) > 0)
      await client.query(
        `INSERT INTO reward_transactions(reward_id,customer_id,transaction_type,amount,reason,actor_id)
      VALUES($1,$2,'revocation',$3,$4,$5)`,
        [
          rewardId,
          reward["referrer_id"],
          reward["remaining_amount"],
          reason.trim(),
          adminId,
        ],
      );
  });
}

export async function redeemRewardCredit(
  customerId: string,
  bookingType: "studio" | "shared_service",
  bookingId: string,
  requestedAmount?: number,
  idempotencyKey?: string,
  operationId?: string,
  serviceType?: SharedServiceType,
) {
  if (
    requestedAmount !== undefined &&
    (!Number.isFinite(requestedAmount) || requestedAmount <= 0)
  )
    throw AppError.badRequest("Reward amount must be greater than zero");
  return tx(async (client) => {
    const operationKey = idempotencyKey
      ? `header:${idempotencyKey}`
      : operationId
        ? `operation:${operationId}`
        : undefined;
    if (operationKey) {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        operationKey,
      ]);
      const prior = await client.query(
        "SELECT customer_id,booking_type,booking_id,payment_id,amount,remaining_balance_after,outstanding_after FROM reward_redemption_requests WHERE operation_key=$1",
        [operationKey],
      );
      if (prior.rows[0]) {
        const p = prior.rows[0] as {
          customer_id: string;
          booking_type: string;
          booking_id: string;
          payment_id: string;
          amount: number;
          remaining_balance_after: number;
          outstanding_after: number;
        };
        if (
          p.customer_id !== customerId ||
          p.booking_type !== bookingType ||
          p.booking_id !== bookingId
        )
          throw AppError.conflict(
            "Idempotency-Key was already used for another request",
          );
        return {
          paymentId: p.payment_id,
          amount: Number(p.amount),
          remainingBalance: Number(p.remaining_balance_after),
          outstanding: Number(p.outstanding_after),
          replayed: true,
        };
      }
    }
    const booking =
      bookingType === "studio"
        ? await client.query(
            "SELECT id,customer_id,is_test,status,submitted_at,shoot_cost_snapshot+additional_photo_charges AS total FROM studio_bookings WHERE id=$1 FOR UPDATE",
            [bookingId],
          )
        : await client.query(
            "SELECT id,customer_id,is_test,status,service_type,booking_total AS total FROM service_bookings WHERE id=$1 AND service_type=$2 FOR UPDATE",
            [bookingId, serviceType],
          );
    const b = booking.rows[0] as
      | {
          id: string;
          customer_id: string;
          is_test: boolean;
          status: string;
          submitted_at?: Date | null;
          total: number;
        }
      | undefined;
    if (!b || b.customer_id !== customerId || b.is_test)
      throw AppError.notFound("Booking not found");
    if (
      !["pending_review", "in_progress"].includes(b.status) ||
      (bookingType === "studio" && !b.submitted_at)
    )
      throw AppError.conflict(
        "Reward credit can only be applied to an active submitted booking",
      );
    const payments =
      bookingType === "studio"
        ? await client.query(
            "SELECT COALESCE(sum(COALESCE(actual_amount,amount)),0) AS paid FROM studio_booking_payments WHERE booking_id=$1 AND payment_status='paid'",
            [bookingId],
          )
        : await client.query(
            "SELECT COALESCE(sum(COALESCE(actual_amount,amount)),0) AS paid FROM service_booking_payments WHERE booking_id=$1 AND payment_status='paid'",
            [bookingId],
          );
    const outstanding = Math.max(
      0,
      Number(b.total) - Number((payments.rows[0] as { paid: number }).paid),
    );
    if (outstanding <= 0) throw AppError.conflict("Booking is fully paid");
    const expired = await client.query(
      "UPDATE referral_rewards SET status='expired',remaining_amount=0 WHERE referrer_id=$1 AND status='granted' AND expires_at<=now() RETURNING id,remaining_amount",
      [customerId],
    );
    for (const reward of expired.rows as {
      id: string;
      remaining_amount: number;
    }[])
      if (Number(reward.remaining_amount) > 0)
        await client.query(
          "INSERT INTO reward_transactions(reward_id,customer_id,transaction_type,amount,reason) VALUES($1,$2,'expiry',$3,'Reward expired')",
          [reward.id, customerId, reward.remaining_amount],
        );
    const lots = await client.query(
      "SELECT id,remaining_amount FROM referral_rewards WHERE referrer_id=$1 AND status='granted' AND (expires_at IS NULL OR expires_at>now()) AND remaining_amount>0 ORDER BY granted_at,id FOR UPDATE",
      [customerId],
    );
    const available = lots.rows.reduce(
      (s, r) =>
        s + Number((r as { remaining_amount: number }).remaining_amount),
      0,
    );
    const amount = fromMinorUnits(
      Math.min(
        toMinorUnits(outstanding),
        toMinorUnits(available),
        requestedAmount === undefined
          ? Number.MAX_SAFE_INTEGER
          : toMinorUnits(requestedAmount),
      ),
    );
    if (amount <= 0) throw AppError.conflict("No available reward credit");
    const ref = `REWARD-${randomBytes(18).toString("hex")}`;
    let paymentId: string;
    if (bookingType === "studio") {
      const ins = await client.query(
        `INSERT INTO studio_booking_payments(booking_id,payment_method,payment_reference,amount,actual_amount,payment_status,submitted_at,approved_at)
     VALUES($1,'rewards',$2,$3,$3,'paid',now(),now()) RETURNING id`,
        [bookingId, ref, amount],
      );
      paymentId = (ins.rows[0] as { id: string }).id;
      const row = await client.query(
        `SELECT b.shoot_cost_snapshot,b.additional_photo_charges,
     COALESCE(sum(a.amount) FILTER(WHERE a.component='shoot'),0) AS paid_shoot,
     COALESCE(sum(a.amount) FILTER(WHERE a.component='additional_photos'),0) AS paid_photos
     FROM studio_bookings b LEFT JOIN studio_booking_payments p ON p.booking_id=b.id AND p.payment_status='paid'
     LEFT JOIN studio_booking_payment_allocations a ON a.payment_id=p.id WHERE b.id=$1
     GROUP BY b.id,b.shoot_cost_snapshot,b.additional_photo_charges`,
        [bookingId],
      );
      const snap = row.rows[0] as {
        shoot_cost_snapshot: number;
        additional_photo_charges: number;
        paid_shoot: number;
        paid_photos: number;
      };
      const shoot = Math.min(
        amount,
        Math.max(0, Number(snap.shoot_cost_snapshot) - Number(snap.paid_shoot)),
      );
      const allocs = [
        ["shoot", shoot],
        [
          "additional_photos",
          Math.min(
            Math.max(0, amount - shoot),
            Math.max(
              0,
              Number(snap.additional_photo_charges) - Number(snap.paid_photos),
            ),
          ),
        ],
      ] as const;
      for (const [component, value] of allocs)
        if (value > 0)
          await client.query(
            "INSERT INTO studio_booking_payment_allocations(payment_id,component,amount) VALUES($1,$2,$3)",
            [paymentId, component, value],
          );
    } else {
      const ins = await client.query(
        `INSERT INTO service_booking_payments(booking_id,payment_method,payment_reference,amount,actual_amount,payment_status,submitted_at,approved_at)
    VALUES($1,'rewards',$2,$3,$3,'paid',now(),now()) RETURNING id`,
        [bookingId, ref, amount],
      );
      paymentId = (ins.rows[0] as { id: string }).id;
    }
    await enqueueStudioCalendarSync(
      client,
      bookingId,
      "create",
      bookingType === "studio" ? "studio" : serviceType!,
    );
    if (operationKey)
      await client.query(
        "INSERT INTO reward_redemption_requests(idempotency_key,operation_key,customer_id,booking_type,booking_id,payment_id,amount,requested_amount,remaining_balance_after,outstanding_after) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [
          idempotencyKey ?? operationId!,
          operationKey,
          customerId,
          bookingType,
          bookingId,
          paymentId,
          amount,
          requestedAmount ?? null,
          Math.max(0, available - amount),
          Math.max(0, outstanding - amount),
        ],
      );
    let left = amount;
    for (const lot of lots.rows as { id: string; remaining_amount: number }[]) {
      if (left <= 0) break;
      const used = Math.min(left, Number(lot.remaining_amount));
      await client.query(
        "UPDATE referral_rewards SET remaining_amount=remaining_amount-$2,status=CASE WHEN remaining_amount-$2<=0 THEN 'redeemed' ELSE 'granted' END WHERE id=$1",
        [lot.id, used],
      );
      await client.query(
        `INSERT INTO reward_transactions(reward_id,customer_id,transaction_type,amount,${bookingType === "studio" ? "studio_payment_id" : "shared_service_payment_id"},idempotency_key)
    VALUES($1,$2,'redemption',$3,$4,$5)`,
        [
          lot.id,
          customerId,
          used,
          paymentId,
          operationKey ? `${operationKey}:${lot.id}`.slice(0, 120) : null,
        ],
      );
      left = Math.round((left - used) * 100) / 100;
    }
    return {
      paymentId,
      amount,
      remainingBalance: Math.max(0, available - amount),
      outstanding: Math.max(0, outstanding - amount),
    };
  });
}

export async function grantEligibleReferralReward(
  client: PoolClient,
  bookingType: "studio" | "shared_service",
  bookingId: string,
): Promise<void> {
  const booking =
    bookingType === "studio"
      ? await client.query(
          `SELECT b.id,b.customer_id,b.status,b.is_test,b.shoot_cost_snapshot+b.additional_photo_charges AS total,
        COALESCE((SELECT sum(COALESCE(actual_amount,amount))
          FROM studio_booking_payments WHERE booking_id=b.id AND payment_status='paid'),0) AS paid
        FROM studio_bookings b WHERE b.id=$1 FOR UPDATE`,
          [bookingId],
        )
      : await client.query(
          `SELECT b.id,b.customer_id,b.status,b.is_test,b.booking_total AS total,
        COALESCE((SELECT sum(COALESCE(actual_amount,amount))
          FROM service_booking_payments WHERE booking_id=b.id AND payment_status='paid'),0) AS paid
        FROM service_bookings b WHERE b.id=$1 FOR UPDATE`,
          [bookingId],
        );
  const b = booking.rows[0] as
    | {
        id: string;
        customer_id: string;
        status: string;
        is_test: boolean;
        total: number;
        paid: number;
      }
    | undefined;
  if (
    !b ||
    !isReferralBookingEligible({
      status: b.status,
      isTest: b.is_test,
      total: Number(b.total),
      paid: Number(b.paid),
    })
  )
    return;
  const referralResult = await client.query(
    `SELECT r.*,s.reward_type,s.reward_value,s.reward_expiry_days FROM customer_referrals r
    CROSS JOIN referral_program_settings s WHERE r.referred_id=$1 AND (r.attribution_expires_at IS NULL OR r.attribution_expires_at>=now()) AND s.singleton=true FOR UPDATE OF r`,
    [b.customer_id],
  );
  const referral = referralResult.rows[0] as
    | Record<string, unknown>
    | undefined;
  if (!referral) {
    await client.query(
      `UPDATE referral_rewards SET status='expired' WHERE booking_type=$1
      AND COALESCE(studio_booking_id,shared_service_booking_id)=$2 AND status='pending'
      AND EXISTS(SELECT 1 FROM customer_referrals r WHERE r.referred_id=$3 AND r.attribution_expires_at IS NOT NULL AND r.attribution_expires_at<now())`,
      [bookingType, bookingId, b.customer_id],
    );
    return;
  }
  const already = await client.query(
    "SELECT id FROM referral_rewards WHERE referred_id=$1 AND (status IN ('granted','redeemed','expired') OR (status='revoked' AND granted_at IS NOT NULL))",
    [b.customer_id],
  );
  if (already.rows[0]) {
    await client.query(
      `UPDATE referral_rewards SET status='revoked',revocation_reason='Another qualifying booking already earned the referral reward'
      WHERE referred_id=$1 AND status='pending'`,
      [b.customer_id],
    );
    return;
  }
  const existing = await client.query(
    "SELECT id,status FROM referral_rewards WHERE booking_type=$1 AND COALESCE(studio_booking_id,shared_service_booking_id)=$2 FOR UPDATE",
    [bookingType, bookingId],
  );
  if (
    (existing.rows[0] as { status: string } | undefined)?.status !== "pending"
  ) {
    if (existing.rows[0]) return;
  }
  const type = String(referral["reward_type"]);
  const rate = Number(referral["reward_value"]);
  const amount = calculateReferralRewardAmount(
    Number(b.total),
    type as "percentage" | "fixed",
    rate,
  );
  if (amount <= 0) return;
  const inserted = existing.rows[0]
    ? await client.query(
        `UPDATE referral_rewards SET status='granted',qualifying_amount=$2,reward_type=$3,reward_rate=$4,amount=$5,remaining_amount=$5,granted_at=now(),expires_at=CASE WHEN $6::int IS NULL THEN NULL ELSE now()+($6::int*interval '1 day') END WHERE id=$1 RETURNING id`,
        [
          (existing.rows[0] as { id: string }).id,
          b.total,
          type,
          rate,
          amount,
          referral["reward_expiry_days"],
        ],
      )
    : await client.query(
        `INSERT INTO referral_rewards(referral_id,referrer_id,referred_id,booking_type,studio_booking_id,shared_service_booking_id,
    status,qualifying_amount,reward_type,reward_rate,amount,remaining_amount,granted_at,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,'granted',$7,$8,$9,$10,$10,now(),CASE WHEN $11::int IS NULL THEN NULL ELSE now()+($11::int*interval '1 day') END) RETURNING id`,
        [
          referral["id"],
          referral["referrer_id"],
          b.customer_id,
          bookingType,
          bookingType === "studio" ? bookingId : null,
          bookingType === "shared_service" ? bookingId : null,
          b.total,
          type,
          rate,
          amount,
          Number(referral["reward_expiry_days"]),
        ],
      );
  const rewardId = (inserted.rows[0] as { id: string }).id;
  await client.query(
    "INSERT INTO reward_transactions(reward_id,customer_id,transaction_type,amount) VALUES($1,$2,'grant',$3)",
    [rewardId, referral["referrer_id"], amount],
  );
}

export async function createPendingReferralReward(
  client: PoolClient,
  bookingType: "studio" | "shared_service",
  bookingId: string,
) {
  const b =
    bookingType === "studio"
      ? await client.query(
          "SELECT id,customer_id,is_test,shoot_cost_snapshot+additional_photo_charges AS total FROM studio_bookings WHERE id=$1",
          [bookingId],
        )
      : await client.query(
          "SELECT id,customer_id,is_test,booking_total AS total FROM service_bookings WHERE id=$1",
          [bookingId],
        );
  const booking = b.rows[0] as
    | { customer_id: string; is_test: boolean; total: number }
    | undefined;
  if (!booking || booking.is_test) return;
  const r = await client.query(
    `SELECT r.id,r.referrer_id,r.referred_id,r.attribution_expires_at,s.reward_type,s.reward_value FROM customer_referrals r CROSS JOIN referral_program_settings s
  WHERE r.referred_id=$1 AND (r.attribution_expires_at IS NULL OR r.attribution_expires_at>=now()) AND s.singleton=true`,
    [booking.customer_id],
  );
  const referral = r.rows[0] as Record<string, unknown> | undefined;
  if (!referral) return;
  const type = String(referral["reward_type"]);
  const rate = Number(referral["reward_value"]);
  const amount = calculateReferralRewardAmount(
    Number(booking.total),
    type as "percentage" | "fixed",
    rate,
  );
  await client.query(
    `INSERT INTO referral_rewards(referral_id,referrer_id,referred_id,booking_type,studio_booking_id,shared_service_booking_id,status,qualifying_amount,reward_type,reward_rate,amount,remaining_amount)
  VALUES($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9,$10,0) ON CONFLICT DO NOTHING`,
    [
      referral["id"],
      referral["referrer_id"],
      booking.customer_id,
      bookingType,
      bookingType === "studio" ? bookingId : null,
      bookingType === "shared_service" ? bookingId : null,
      booking.total,
      type,
      rate,
      amount,
    ],
  );
}

async function tx<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const v = await work(c);
    await c.query("COMMIT");
    return v;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
