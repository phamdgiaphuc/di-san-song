import test from 'node:test';
import assert from 'node:assert/strict';
import type { Booking, PassportSummary, Provider, Tour, TourSlot } from '../types/domain';
import type { AppDataset } from './appTypes';
import {
  applyProviderOverlay,
  applyPublicData,
  mapPublicBootstrapPayload,
  type ProviderOverlay,
} from './bootstrapMerge';

const emptyDataset: AppDataset = {
  providers: [],
  tours: [],
  slots: [],
  bookings: [],
  reviews: [],
  passport: null,
  leaderboard: [],
};

const samplePublicPayload = {
  providers: [
    {
      id: 'prov-1',
      business_name: 'Lò Gốm A',
      artisan_name: 'Nghệ nhân A',
      craft: 'Gốm',
      address: 'Bát Tràng',
      province: 'Hà Nội',
      bio: 'Bio',
      verification_status: 'approved',
      community_score: 10,
      experience_score: 20,
      stamp_title: 'Gốm A',
      stamp_location: 'Hà Nội',
    },
  ],
  tours: [
    {
      id: 'tour-pub-1',
      provider_id: 'prov-1',
      title: 'Tour Công Khai',
      craft: 'Gốm',
      duration_minutes: 90,
      price_per_person: 250000,
      max_capacity: 10,
      description: 'Desc',
      highlights: ['H1'],
      status: 'published',
      is_active: true,
    },
  ],
  slots: [
    {
      id: 'slot-pub-1',
      tour_id: 'tour-pub-1',
      date: '2026-12-30',
      start_time: '09:00',
      capacity: 10,
      booked_seats: 2,
      status: 'open',
      is_locked: false,
    },
  ],
  reviews: [
    {
      id: 'rev-1',
      booking_id: 'bk-1',
      tour_id: 'tour-pub-1',
      provider_id: 'prov-1',
      visitor_id: 'user-1',
      visitor_name: 'Khách 1',
      rating: 5,
      comment: 'Tuyệt vời',
      created_at: '2026-12-01T00:00:00Z',
    },
  ],
  rankings: {
    entries: [
      {
        rank: 1,
        provider: {
          id: 'prov-1',
          business_name: 'Lò Gốm A',
          artisan_name: 'Nghệ nhân A',
          craft: 'Gốm',
          address: 'Bát Tràng',
          province: 'Hà Nội',
          verification_status: 'approved',
        },
        social_score: 12,
        experience_score: 24,
        weekly_score: 19.2,
        avg_rating: 5,
        review_count: 1,
        completed_bookings: 3,
        anti_cheat_flags: [],
      },
    ],
  },
};

function makeProviderOverlay(): ProviderOverlay {
  const provider: Provider = {
    id: 'prov-1',
    name: 'Lò Gốm A',
    artisanName: 'Nghệ nhân A',
    craft: 'Gốm',
    address: 'Bát Tràng',
    province: 'Hà Nội',
    phone: '0987654321',
    bio: 'Bio private',
    verificationStatus: 'approved',
    commissionRate: 12,
    communityScore: 10,
    experienceScore: 20,
    bankName: 'VCB',
    bankAccount: '1234',
    bankOwner: 'NGHE NHAN A',
    stampTitle: 'Gốm A',
    stampLocation: 'Hà Nội',
  };
  const draftTour: Tour = {
    id: 'tour-draft-1',
    providerId: 'prov-1',
    title: 'Tour Nháp Của Tôi',
    craft: 'Gốm',
    durationMinutes: 120,
    pricePerPerson: 300000,
    maxCapacity: 8,
    description: 'Draft',
    highlights: [],
    status: 'draft',
    isActive: false,
    addons: [],
  };
  const draftSlot: TourSlot = {
    id: 'slot-draft-1',
    tourId: 'tour-draft-1',
    date: '2027-01-05',
    startTime: '14:00',
    capacity: 8,
    bookedSeats: 0,
    status: 'open',
    isLocked: false,
  };
  const booking = {
    id: 'bk-prov-1',
    code: 'DSS-AAA111',
    tourId: 'tour-pub-1',
    slotId: 'slot-pub-1',
    providerId: 'prov-1',
    visitorId: 'user-9',
    visitorName: 'Khách',
    visitorCccd: '***',
    visitorPhone: '0900000000',
    guests: 2,
    totalAmount: 500000,
    discountAmount: 0,
    status: 'confirmed',
    paymentStatus: 'paid',
    holdExpiresAt: '2026-12-30T00:00:00Z',
    rescheduleCount: 0,
    craftStatus: 'none',
    refundAmount: 0,
    createdAt: '2026-12-20T00:00:00Z',
  } as Booking;

  return {
    provider,
    tours: [draftTour],
    slots: [draftSlot],
    bookings: [booking],
  };
}

test('bootstrap before provider overlay matches provider overlay before bootstrap', () => {
  const pubMapped = mapPublicBootstrapPayload(samplePublicPayload);
  const overlay = makeProviderOverlay();

  // Order A: public bootstrap finishes first, provider overlay finishes second
  const afterPublicFirst = applyPublicData(emptyDataset, pubMapped, null);
  const orderA = applyProviderOverlay(afterPublicFirst, overlay);

  // Order B: provider overlay finishes first, public bootstrap finishes second
  const afterOverlayFirst = applyProviderOverlay(emptyDataset, overlay);
  const orderB = applyPublicData(afterOverlayFirst, pubMapped, overlay);

  assert.deepEqual(orderA, orderB);
  assert.equal(orderA.providers.length, 1);
  assert.equal(orderA.providers[0].bankAccount, '1234');
  assert.equal(orderA.tours.length, 2);
  assert.equal(orderA.tours[0].id, 'tour-draft-1');
  assert.equal(orderA.slots.length, 2);
  assert.equal(orderA.bookings.length, 1);
  assert.equal(orderA.reviews.length, 1);
  assert.equal(orderA.leaderboard.length, 1);
});

test('public bootstrap arriving after customer private data preserves bookings and passport', () => {
  const pubMapped = mapPublicBootstrapPayload(samplePublicPayload);
  const passport: PassportSummary = {
    level: 'explorer',
    levelLabel: 'Người khám phá',
    totalStamps: 2,
    distinctCrafts: 2,
    unlockedVouchers: [],
    badges: [],
    stamps: [],
  };
  const customerBooking = {
    id: 'bk-cust-1',
    code: 'DSS-BBB222',
    tourId: 'tour-pub-1',
    slotId: 'slot-pub-1',
    providerId: 'prov-1',
    visitorId: 'user-1',
    visitorName: 'Du khách',
    visitorCccd: '001099000001',
    visitorPhone: '0901234567',
    guests: 1,
    totalAmount: 250000,
    discountAmount: 0,
    status: 'confirmed',
    paymentStatus: 'paid',
    holdExpiresAt: '2026-12-30T00:00:00Z',
    rescheduleCount: 0,
    craftStatus: 'none',
    refundAmount: 0,
    createdAt: '2026-12-20T00:00:00Z',
  } as Booking;

  const prev: AppDataset = {
    ...emptyDataset,
    bookings: [customerBooking],
    passport,
  };

  const next = applyPublicData(prev, pubMapped, null);
  assert.equal(next.tours.length, 1);
  assert.equal(next.bookings.length, 1);
  assert.equal(next.bookings[0].id, 'bk-cust-1');
  assert.deepEqual(next.passport, passport);
});

test('provider description maps from public payload and updates consistently with overlay', () => {
  const pubWithoutDesc = mapPublicBootstrapPayload(samplePublicPayload);
  assert.equal(pubWithoutDesc.providers[0].description, '');

  const pubWithDesc = mapPublicBootstrapPayload({
    ...samplePublicPayload,
    providers: [
      {
        ...samplePublicPayload.providers[0],
        description: 'Giới thiệu làng nghề từ public bootstrap.',
      },
    ],
  });
  assert.equal(
    pubWithDesc.providers[0].description,
    'Giới thiệu làng nghề từ public bootstrap.'
  );

  const overlay = makeProviderOverlay();
  overlay.provider = {
    ...overlay.provider,
    description: 'Giới thiệu mới nhất từ provider overlay.',
  };

  const afterPublicFirst = applyPublicData(emptyDataset, pubWithDesc, null);
  const orderA = applyProviderOverlay(afterPublicFirst, overlay);

  const afterOverlayFirst = applyProviderOverlay(emptyDataset, overlay);
  const orderB = applyPublicData(afterOverlayFirst, pubWithDesc, overlay);

  assert.deepEqual(orderA, orderB);
  assert.equal(orderA.providers[0].description, 'Giới thiệu mới nhất từ provider overlay.');
});
