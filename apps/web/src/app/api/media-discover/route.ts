import { catalogMediaTypeSchema, type MediaSearchSuggestion } from '@bookself/shared';
import { type NextRequest, NextResponse } from 'next/server';
import { discoverLiveMovies, discoverLiveMusic, discoverLiveSeries } from '@/lib/live-media-server';

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const parsedType = catalogMediaTypeSchema.safeParse(searchParams.get('type')?.trim());
  if (!parsedType.success) {
    return NextResponse.json(
      { code: 'validation_error', message: 'type deve ser movie, series ou music' },
      { status: 400 },
    );
  }

  const rawLimit = searchParams.get('limit')?.trim();
  let limit = 12;
  if (rawLimit) {
    const parsedLimit = Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 20) {
      return NextResponse.json(
        { code: 'validation_error', message: 'limit deve estar entre 1 e 20' },
        { status: 400 },
      );
    }
    limit = parsedLimit;
  }

  try {
    let items: MediaSearchSuggestion[];
    if (parsedType.data === 'movie') {
      items = await discoverLiveMovies(limit);
    } else if (parsedType.data === 'music') {
      items = await discoverLiveMusic(limit);
    } else {
      items = await discoverLiveSeries(limit);
    }

    return NextResponse.json({ items });
  } catch (err) {
    return NextResponse.json(
      {
        code: 'upstream_error',
        message: err instanceof Error ? err.message : 'Falha ao carregar catálogo ao vivo',
      },
      { status: 502 },
    );
  }
}
