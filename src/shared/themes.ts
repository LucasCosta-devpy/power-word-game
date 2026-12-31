/** Países do mundo. São estilos inspirados, com cidades fictícias. */
export interface Theme {
  country: string;
  city: string;
  hello: string[];
  /** Cores de fachada: torres, prédios médios e casas. */
  tower: number[];
  mid: number[];
  house: number[];
  roof: number;
  /** Tipos de árvore (ver PropType). */
  trees: number[];
  ground: number;
  /** Andares dos arranha-céus do centro e dos prédios médios. */
  levels: { high: [number, number]; mid: [number, number] };
  taxi: number;
  farm: 'cow' | 'horse' | 'camel';
}

export const THEMES: Theme[] = [
  {
    country: 'Brasil', city: 'Nova Aurora', hello: ['E aí!', 'Bom dia!', 'Opa, beleza?'],
    tower: [0xd8d2c4, 0x9db4c6, 0xcbb592, 0xa9c2b4], mid: [0xe08a5a, 0xe8bf62, 0x6fb39a, 0xd96f73, 0x78a6d6],
    house: [0xf2c48d, 0xbfe0a8, 0xf59f8f, 0xaecbee, 0xf6e08f], roof: 0xb5523b, trees: [1, 2, 1], ground: 0x6aa84a,
    levels: { high: [14, 30], mid: [3, 7] }, taxi: 0xf4f4f2, farm: 'cow',
  },
  {
    country: 'Japão', city: 'Sakuragawa', hello: ['Konnichiwa!', 'Ohayou!'],
    tower: [0xe7e9ee, 0x8d9bb0, 0xc9ccd6], mid: [0xeeeae2, 0xb8c4cc, 0x9b8f86, 0xdfd4c2],
    house: [0xefe9dc, 0xcfc6b6, 0xd9dee2], roof: 0x3d4a5c, trees: [3, 3, 1], ground: 0x74a85a,
    levels: { high: [16, 34], mid: [4, 8] }, taxi: 0x2f8f5b, farm: 'cow',
  },
  {
    country: 'França', city: 'Vila Lumière', hello: ['Bonjour!', 'Salut!'],
    tower: [0xe4d6b8, 0xd9c7a2, 0xede2c9], mid: [0xe9dcc0, 0xdcc9a4, 0xf0e6d0, 0xd2bd98],
    house: [0xece0c6, 0xd8b99a, 0xc9d3c4], roof: 0x4f5b66, trees: [4, 1, 1], ground: 0x79a24f,
    levels: { high: [9, 16], mid: [3, 5] }, taxi: 0x23262d, farm: 'horse',
  },
  {
    country: 'Egito', city: 'Porto das Dunas', hello: ['Salaam!', 'Ahlan!'],
    tower: [0xd9b98a, 0xc9a577, 0xe6cc9f], mid: [0xdfbd85, 0xcda06c, 0xeed3a2, 0xbf8f60],
    house: [0xe5c590, 0xd3a86f, 0xf0dab0], roof: 0xc08a52, trees: [2, 2, 2], ground: 0xd8bd83,
    levels: { high: [10, 22], mid: [2, 5] }, taxi: 0xe8e8e6, farm: 'camel',
  },
  {
    country: 'Estados Unidos', city: 'Liberty Bay', hello: ['Hey there!', 'Hi!'],
    tower: [0x8fa9c4, 0x6c8099, 0xb8c6d4, 0x9aa0b8], mid: [0xb9604a, 0x8a5a4a, 0xc7a27a, 0x6f7f95],
    house: [0xdfe6ea, 0xc7b7a3, 0xa9bccf], roof: 0x6b4a3f, trees: [1, 1, 4], ground: 0x669a4a,
    levels: { high: [20, 40], mid: [4, 9] }, taxi: 0xf5c518, farm: 'horse',
  },
];
