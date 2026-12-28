/** Recent pages' pictures for the Ctrl+Tab strip. Memory only: they never reach the disk. */
export class PagePictures {
  private pictures = new Map<string, { url: string; src: string }>()

  constructor(private readonly limit = 60) {}

  set(id: string, url: string, src: string): void {
    this.pictures.delete(id)
    this.pictures.set(id, { url, src })
    if (this.pictures.size > this.limit) this.pictures.delete(this.pictures.keys().next().value!)
  }

  /** Null once the page has moved to another address: an old picture would mislead. */
  get(id: string, url: string): string | null {
    const picture = this.pictures.get(id)
    return picture?.url === url ? picture.src : null
  }

  clear(): void {
    this.pictures.clear()
  }
}
