import type {
  Booking,
  PassportSummary,
  Provider,
  Review,
  Tour,
  TourSlot,
  User,
} from '../types/domain';

export function mapUser(raw: any): User {
  const roles: string[] = raw.roles || [];
  const role = roles.includes('provider') ? 'provider' : 'customer';
  return {
    id: raw.id,
    name: raw.full_name || raw.name || '',
    phone: raw.phone || '',
    email: raw.email || undefined,
    cccd: raw.cccd || undefined,
    role,
    roles,
    providerId: raw.provider_id || undefined,
    createdAt: raw.created_at || new Date().toISOString(),
  };
}

export function mapProvider(raw: any): Provider {
  return {
    id: raw.id,
    name: raw.business_name || raw.name || '',
    artisanName: raw.artisan_name || '',
    craft: raw.craft || 'Gốm',
    address: raw.address || '',
    province: raw.province || 'Việt Nam',
    phone: raw.phone || '',
    bio: raw.bio || '',
    description: typeof raw.description === 'string' ? raw.description : '',
    verificationStatus: raw.verification_status || 'approved',
    commissionRate: Number(raw.commission_rate ?? 10),
    communityScore: Number(raw.community_score ?? 0),
    experienceScore: Number(raw.experience_score ?? 0),
    bankName: raw.bank_name || '',
    bankAccount: raw.bank_account || '',
    bankOwner: raw.bank_owner || '',
    stampTitle: raw.stamp_title || '',
    stampLocation: raw.stamp_location || '',
    stampedVisitorsCount:
      raw.stamped_visitors_count !== undefined ? Number(raw.stamped_visitors_count) : undefined,
    totalStampsIssued:
      raw.total_stamps_issued !== undefined ? Number(raw.total_stamps_issued) : undefined,
    craftStatusCounts:
      raw.craft_status_counts && typeof raw.craft_status_counts === 'object'
        ? raw.craft_status_counts
        : undefined,
  };
}

export function mapTour(raw: any): Tour {
  return {
    id: raw.id,
    providerId: raw.provider_id,
    title: raw.title,
    craft: raw.craft,
    durationMinutes: Number(raw.duration_minutes),
    pricePerPerson: Number(raw.price_per_person),
    maxCapacity: Number(raw.max_capacity),
    description: raw.description,
    highlights: raw.highlights || [],
    imageUrl: raw.image_url || undefined,
    status: raw.status || 'published',
    reviewNotes: raw.review_notes || undefined,
    autoDeleteAt: raw.auto_delete_at || undefined,
    hasPendingRevision: Boolean(raw.has_pending_revision),
    isActive: Boolean(raw.is_active ?? true),
    groupDiscountMinGuests: raw.group_discount_min_guests ?? undefined,
    groupDiscountPercent: raw.group_discount_percent ?? undefined,
    addons: raw.addons || [],
  };
}

export function mapSlot(raw: any): TourSlot {
  return {
    id: raw.id,
    tourId: raw.tour_id,
    date: raw.date,
    startTime: raw.start_time,
    startAt: raw.start_at,
    endAt: raw.end_at,
    capacity: Number(raw.capacity),
    bookedSeats: Number(raw.booked_seats ?? raw.booked_count ?? 0),
    status: raw.status || 'open',
    isLocked: Boolean(raw.is_locked ?? false),
  };
}

export function mapBooking(raw: any): Booking {
  return {
    id: raw.id,
    code: raw.code,
    tourId: raw.tour_id,
    slotId: raw.slot_id || raw.session_id,
    providerId: raw.provider_id,
    visitorId: raw.visitor_id,
    visitorName: raw.visitor_name,
    visitorCccd: raw.visitor_cccd,
    visitorPhone: raw.visitor_phone,
    visitorEmail: raw.visitor_email || undefined,
    guests: Number(raw.guests),
    totalAmount: Number(raw.total_amount),
    discountAmount: raw.discount_amount ? Number(raw.discount_amount) : undefined,
    voucherCode: raw.voucher_code || undefined,
    selectedAddons: raw.selected_addons || [],
    companions: raw.companions || [],
    status: raw.status,
    paymentStatus: raw.payment_status || 'unpaid',
    capturedAmount: raw.captured_amount !== undefined ? Number(raw.captured_amount) : undefined,
    retainedAmount: raw.retained_amount !== undefined ? Number(raw.retained_amount) : undefined,
    refundStatus: raw.refund_status || undefined,
    refundReason: raw.refund_reason || undefined,
    effectiveRefundPercent:
      raw.effective_refund_percent === null || raw.effective_refund_percent === undefined
        ? raw.effective_refund_percent
        : Number(raw.effective_refund_percent),
    tourTitle: raw.tour_title || undefined,
    tourStatus: raw.tour_status || undefined,
    providerName: raw.provider_name || undefined,
    slotDate: raw.slot_date || undefined,
    slotStartTime: raw.slot_start_time || undefined,
    slotStartAt: raw.slot_start_at || undefined,
    slotEndAt: raw.slot_end_at || undefined,
    orderRef: raw.order_ref || undefined,
    paymentUrl: raw.payment_url || undefined,
    canRetryPayment: Boolean(raw.can_retry_payment),
    checkinToken: raw.checkin_token || undefined,
    checkinMethod:
      raw.checkin_method === 'qr' || raw.checkin_method === 'code_fallback'
        ? raw.checkin_method
        : undefined,
    createdAt: raw.created_at,
    holdExpiresAt: raw.hold_expires_at,
    paidAt: raw.paid_at || undefined,
    checkedInAt: raw.checked_in_at || undefined,
    stampedAt: raw.stamped_at || raw.completed_at || undefined,
    rescheduleCount: Number(raw.reschedule_count ?? 0),
    craftStatus: raw.craft_status || 'none',
    craftNote: raw.craft_note || undefined,
    craftUpdatedAt: raw.craft_updated_at || undefined,
    cancelledReason: raw.cancelled_reason || undefined,
    cancelledAt: raw.cancelled_at || undefined,
    refundAmount: raw.refund_amount ? Number(raw.refund_amount) : 0,
    reviewId: raw.review_id || undefined,
  };
}

export function mapReview(raw: any): Review {
  return {
    id: raw.id,
    bookingId: raw.booking_id,
    tourId: raw.tour_id,
    providerId: raw.provider_id,
    visitorId: raw.visitor_id,
    visitorName: raw.visitor_name,
    rating: Number(raw.rating),
    comment: raw.comment,
    createdAt: raw.created_at,
    providerReply: raw.provider_reply || undefined,
    repliedAt: raw.replied_at || undefined,
  };
}

export function mapPassportSummary(raw: any): PassportSummary {
  return {
    level: raw.level || 'explorer',
    levelLabel: raw.level_label || 'Người khám phá',
    totalStamps: Number(raw.total_stamps ?? 0),
    distinctCrafts: Number(raw.distinct_crafts ?? 0),
    unlockedVouchers: raw.unlocked_vouchers || [],
    usedVouchers: raw.used_vouchers || [],
    badges: (raw.badges || []).map((b: any) => ({
      id: b.id,
      title: b.title,
      description: b.description,
      requirementLabel: b.requirement_label,
      unlocked: Boolean(b.unlocked),
      progressCurrent: Number(b.progress_current ?? 0),
      progressTarget: Number(b.progress_target ?? 1),
      rewardCode: b.reward_code || undefined,
      rewardUsed: Boolean(b.reward_used ?? false),
    })),
    stamps: (raw.stamps || []).map((s: any) => ({
      id: s.id,
      visitorId: s.visitor_id,
      providerId: s.provider_id,
      tourId: s.tour_id,
      bookingId: s.booking_id,
      title: s.title,
      village: s.village,
      craft: s.craft,
      geoVerified: Boolean(s.geo_verified ?? false),
      stampedAt: s.stamped_at,
    })),
  };
}
