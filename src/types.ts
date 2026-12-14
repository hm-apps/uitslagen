export interface VoteRow {
  postcode: string | number;
  naam?: string;
  wijk?: string;
  totaal_stemmen: number;
  volmachten?: number;
  [party: string]: string | number | undefined;
}

export interface Dataset {
  title: string;
  geojsonFile: string;
  keyType: 'pc4' | 'pc6';
  valueLabel: string;
  partyColors: Record<string, string>;
  data: VoteRow[];
}

export type View = 'partij' | 'volmachten' | 'grootste' | 'tweede';
