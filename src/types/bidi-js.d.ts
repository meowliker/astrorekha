declare module "bidi-js" {
  export default function bidiFactory(): {
    getEmbeddingLevels(text: string): { levels: Uint8Array; paragraphs: { start: number; end: number; level: number }[] };
    getReorderedIndices(text: string, levels: ReturnType<ReturnType<typeof bidiFactory>["getEmbeddingLevels"]>): number[];
  };
}
