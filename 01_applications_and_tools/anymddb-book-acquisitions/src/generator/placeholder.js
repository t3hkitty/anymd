/**
 * AnyMDDB Markdown Placeholder & Wishlist Entry Generator
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

class PlaceholderGenerator {
  /**
   * Create an AnyMDDB Markdown placeholder entry for a book.
   * @param {string} libraryBaseDir - Target library root directory.
   * @param {object} book - Book metadata from feed.
   */
  static createEntry(libraryBaseDir, book) {
    const wishlistDir = path.join(libraryBaseDir, 'wishlist');
    if (!fs.existsSync(wishlistDir)) {
      fs.mkdirSync(wishlistDir, { recursive: true });
    }

    const cleanTitle = (book.title || 'Untitled').trim();
    const cleanAuthor = (book.author || 'Unknown Author').trim();
    
    // File name: "Author - Title.md"
    const safeBaseName = `${cleanAuthor} - ${cleanTitle}`.replace(/[/\\?%*:|"<>]/g, '-').substring(0, 100).trim();
    const filePath = path.join(wishlistDir, `${safeBaseName}.md`);

    // Check if already exists
    if (fs.existsSync(filePath)) {
      return { status: 'already_exists', filePath, title: cleanTitle };
    }

    const tags = Array.isArray(book.tags) ? [...book.tags] : ['wishlist'];
    if (!tags.includes('wishlist')) tags.push('wishlist');

    const virtualFolders = Array.isArray(book.virtual_folders) 
      ? [...book.virtual_folders] 
      : ['Wishlist', 'Acquisitions'];

    const cleanIsbn = (book.isbn || '').toString().trim();
    const cleanSeries = (book.series || '').toString().trim();
    const cleanYear = book.releaseDate ? parseInt(book.releaseDate.substring(0, 4), 10) : (book.year || null);

    // Deterministic unique ID and volume serial
    const slug = (cleanIsbn || `${cleanAuthor}-${cleanTitle}`).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    const uid = `kb-${slug.substring(0, 36)}`;
    const bookSerial = `${uid}-${new Date().toISOString().replace(/[-:T]/g, '').substring(0, 13)}`;

    const frontmatter = {
      uid: uid,
      book_serial: bookSerial,
      title: cleanTitle,
      author: cleanAuthor,
      creator_display: cleanAuthor,
      creator_id: book.creator_id || null,
      medium: book.medium || 'general_ebook',
      publisher: book.publisher || '',
      isbn: cleanIsbn,
      asin: book.asin || '',
      release_date: book.releaseDate || '',
      status: 'wishlist',
      source_list: book.sourceList || 'Curated Ingestion',
      cover_url: book.coverUrl || '',
      created_at: new Date().toISOString(),
      added_at: new Date().toISOString(),
      tags: tags,
      virtual_folders: virtualFolders,
      major_category: book.major_category || 'Fiction',
      primary_tag: book.primary_tag || (tags.length > 0 ? tags[0] : 'wishlist'),
      genres: Array.isArray(book.genres) ? book.genres : [],
      content_warnings: Array.isArray(book.content_warnings) ? book.content_warnings : [],
      disambiguators: {
        series: cleanSeries || null,
        volume: book.volume !== undefined ? book.volume : null,
        year: isNaN(cleanYear) ? null : cleanYear,
        publisher_or_source: book.publisher || book.sourceList || null,
        identifier: cleanIsbn || book.asin || null
      },
      dedupe_policy: {
        on_same_identity_key: 'alt_format_single_entry',
        on_name_collision_diff_context: 'keep_separate',
        on_ambiguous_match: 'quarantine_review'
      },
      review_status: 'none',
      acquisition: {
        checked_at: null,
        gutenberg_url: null,
        openlibrary_url: null,
        annas_archive_query: `https://annas-archive.org/search?q=${encodeURIComponent(cleanTitle + ' ' + cleanAuthor)}`,
        overdrive_query: `https://www.overdrive.com/search?q=${encodeURIComponent(cleanTitle)}`
      }
    };

    const description = book.description || book.synopsis || 'No synopsis provided.';
    const content = `---\n${yaml.dump(frontmatter).trim()}\n---\n\n# ${cleanTitle}\n\n**Author**: ${cleanAuthor}\n**Source**: ${frontmatter.source_list}\n**Status**: \`wishlist\`\n\n## Synopsis\n\n${description}\n\n## Acquisition Notes\n- Auto-generated placeholder entry from curated feed.\n`;

    fs.writeFileSync(filePath, content, 'utf-8');

    return { status: 'created', filePath, title: cleanTitle, author: cleanAuthor };
  }

  /**
   * List all current wishlist placeholder entries in the library.
   */
  static listEntries(libraryBaseDir) {
    const wishlistDir = path.join(libraryBaseDir, 'wishlist');
    if (!fs.existsSync(wishlistDir)) return [];

    const files = fs.readdirSync(wishlistDir).filter(f => f.endsWith('.md'));
    const entries = [];

    files.forEach(filename => {
      const filePath = path.join(wishlistDir, filename);
      try {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
        if (match) {
          const fm = yaml.load(match[1]);
          entries.push({
            filename,
            filePath,
            ...fm,
            synopsisPreview: match[2].substring(0, 150)
          });
        }
      } catch (_) {}
    });

    return entries;
  }

  /**
   * Update status of an entry (e.g. from 'wishlist' to 'acquired').
   */
  static updateStatus(filePath, newStatus, acquiredDetails = {}) {
    if (!fs.existsSync(filePath)) throw new Error('File not found');

    const raw = fs.readFileSync(filePath, 'utf-8');
    const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!match) throw new Error('Invalid Markdown frontmatter');

    const fm = yaml.load(match[1]);
    fm.status = newStatus;
    fm.updated_at = new Date().toISOString();
    if (acquiredDetails.localFilePath) {
      fm.local_epub_path = acquiredDetails.localFilePath;
    }

    const newContent = `---\n${yaml.dump(fm).trim()}\n---\n${match[2]}`;
    fs.writeFileSync(filePath, newContent, 'utf-8');
    return fm;
  }
}

module.exports = PlaceholderGenerator;
