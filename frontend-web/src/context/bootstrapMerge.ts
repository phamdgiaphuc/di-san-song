import {
  mapProvider,
  mapReview,
  mapSlot,
  mapTour,
} from '../api/mappers';
import type { Booking, Provider, Review, Tour, TourSlot } from '../types/domain';
import type { LeaderboardEntry } from '../utils/business';
import type { AppDataset } from './appTypes';

export interface MappedPublicBootstrap {
  providers: Provider[];
  tours: Tour[];
  slots: TourSlot[];
  reviews: Review[];
  leaderboard: LeaderboardEntry[];
}

export interface ProviderOverlay {
  provider: Provider;
  tours: Tour[];
  slots: TourSlot[];
  bookings: Booking[];
}

export function mapPublicBootstrapPayload(pub: any): MappedPublicBootstrap {
  const providers = (pub?.providers || []).map(mapProvider);
  const tours = (pub?.tours || []).map(mapTour);
  const slots = (pub?.slots || []).map(mapSlot);
  const reviews = (pub?.reviews || []).map(mapReview);
  const leaderboard: LeaderboardEntry[] = (pub?.rankings?.entries || []).map((e: any) => ({
    rank: e.rank,
    provider: mapProvider(e.provider),
    socialScore: Number(e.social_score ?? 0),
    experienceScore: Number(e.experience_score ?? 0),
    weeklyScore: Number(e.weekly_score ?? 0),
    avgRating: Number(e.avg_rating ?? 0),
    reviewCount: Number(e.review_count ?? 0),
    completedBookings: Number(e.completed_bookings ?? 0),
    antiCheatFlags: e.anti_cheat_flags || [],
  }));
  return { providers, tours, slots, reviews, leaderboard };
}

export function mergePublicWithProviderOverlay(
  pubMapped: Pick<MappedPublicBootstrap, 'providers' | 'tours' | 'slots'>,
  overlay: ProviderOverlay | null
): { providers: Provider[]; tours: Tour[]; slots: TourSlot[] } {
  if (!overlay) {
    return {
      providers: pubMapped.providers,
      tours: pubMapped.tours,
      slots: pubMapped.slots,
    };
  }
  const hasProvider = pubMapped.providers.some((p) => p.id === overlay.provider.id);
  const providers = hasProvider
    ? pubMapped.providers.map((p) => (p.id === overlay.provider.id ? overlay.provider : p))
    : [overlay.provider, ...pubMapped.providers];
  const myTourIds = new Set(overlay.tours.map((t) => t.id));
  const tours = [...overlay.tours, ...pubMapped.tours.filter((t) => !myTourIds.has(t.id))];
  const mySlotIds = new Set(overlay.slots.map((s) => s.id));
  const slots = [...overlay.slots, ...pubMapped.slots.filter((s) => !mySlotIds.has(s.id))];
  return { providers, tours, slots };
}

export function applyPublicData(
  prev: AppDataset,
  pubMapped: MappedPublicBootstrap,
  overlay: ProviderOverlay | null
): AppDataset {
  const merged = mergePublicWithProviderOverlay(pubMapped, overlay);
  return {
    providers: merged.providers,
    tours: merged.tours,
    slots: merged.slots,
    reviews: pubMapped.reviews,
    leaderboard: pubMapped.leaderboard,
    bookings: overlay ? overlay.bookings : prev.bookings,
    passport: overlay ? null : prev.passport,
  };
}

export function applyProviderOverlay(
  prev: AppDataset,
  overlay: ProviderOverlay
): AppDataset {
  const merged = mergePublicWithProviderOverlay(prev, overlay);
  return {
    ...prev,
    providers: merged.providers,
    tours: merged.tours,
    slots: merged.slots,
    bookings: overlay.bookings,
    passport: null,
  };
}
