import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import {
  Market,
  MarketPriceHistory,
  PriceHistoryInterval,
  TrendingOrder,
} from '../models/market.model';
import { environment } from '../../environments/environment';

const API_BASE_URL = environment.apiUrl;
const GAMMA_SEARCH_URL = 'https://gamma-api.polymarket.com/public-search';

interface GammaEventTag {
  label?: string;
}

interface GammaRawMarket extends Market {
  volumeNum?: number | string | null;
  liquidityNum?: number | string | null;
}

interface GammaEvent {
  category?: string | null;
  image?: string | null;
  icon?: string | null;
  tags?: GammaEventTag[];
  markets?: GammaRawMarket[];
}

interface GammaSearchResponse {
  events?: GammaEvent[];
}

function parseJsonArray<T>(raw?: string | null): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function toNumberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeMarket(market: GammaRawMarket, parentEvent?: GammaEvent): Market {
  const outcomeNames =
    Array.isArray(market.outcomeNames) && market.outcomeNames.length > 0
      ? market.outcomeNames
      : parseJsonArray<string>(market.outcomes);
  const outcomePriceValues =
    Array.isArray(market.outcomePriceValues) && market.outcomePriceValues.length > 0
      ? market.outcomePriceValues
      : parseJsonArray<string | number>(market.outcomePrices).map((v) => Number(v) || 0);
  const clobTokenIdList =
    Array.isArray(market.clobTokenIdList) && market.clobTokenIdList.length > 0
      ? market.clobTokenIdList
      : parseJsonArray<string>(market.clobTokenIds);

  return {
    ...market,
    image: market.image ?? parentEvent?.image ?? null,
    icon: market.icon ?? parentEvent?.icon ?? null,
    category: market.category ?? parentEvent?.category ?? parentEvent?.tags?.[0]?.label ?? null,
    volume: toNumberOrNull(market.volumeNum ?? market.volume),
    volume24hr: toNumberOrNull(market.volume24hr),
    liquidity: toNumberOrNull(market.liquidityNum ?? market.liquidity),
    outcomeNames,
    outcomePriceValues,
    clobTokenIdList,
  };
}

@Injectable({ providedIn: 'root' })
export class MarketService {
  constructor(private http: HttpClient) {
  }

  getTrending(
    limit = 20,
    order: TrendingOrder = 'volume24hr',
    ascending = false
  ): Observable<Market[]> {
    const params = new HttpParams()
      .set('limit', limit)
      .set('order', order)
      .set('ascending', ascending);
    return this.http
      .get<Market[]>(`${API_BASE_URL}/markets/trending`, { params })
      .pipe(map((markets) => markets.map((m) => normalizeMarket(m))));
  }

  search(query: string): Observable<Market[]> {
    const params = new HttpParams()
      .set('q', query)
      .set('limit_per_type', 15)
      .set('events_status', 'active');

    return this.http.get<GammaSearchResponse>(GAMMA_SEARCH_URL, { params }).pipe(
      map((res) => {
        const seen = new Set<string>();
        const markets: Market[] = [];

        for (const ev of res.events ?? []) {
          for (const rawMarket of ev.markets ?? []) {
            if (!rawMarket.active || rawMarket.closed || seen.has(rawMarket.id)) {
              continue;
            }
            seen.add(rawMarket.id);
            markets.push(normalizeMarket(rawMarket, ev));
          }
        }

        return markets.sort((a, b) => {
          const scoreA = a.volume24hr ?? a.volume ?? 0;
          const scoreB = b.volume24hr ?? b.volume ?? 0;
          return scoreB - scoreA;
        });
      })
    );
  }

  getById(id: string): Observable<Market> {
    return this.http
      .get<Market>(`${API_BASE_URL}/markets/${encodeURIComponent(id)}`)
      .pipe(map((m) => normalizeMarket(m)));
  }

  getHistory(
    marketId: string,
    tokenId: string,
    interval: PriceHistoryInterval = '1d'
  ): Observable<MarketPriceHistory> {
    const params = new HttpParams().set('tokenId', tokenId).set('interval', interval);

    return this.http.get<MarketPriceHistory>(
      `${API_BASE_URL}/markets/${encodeURIComponent(marketId)}/history`,
      { params }
    );
  }
}
