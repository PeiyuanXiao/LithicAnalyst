import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { apaAuthors, apaCitation, apaCitationParts, apaName, cffAuthors, cffCitationAuthors, cffCitationDoi } from '../src/core/citation';
import { appInfo, citation, creditLine, ISSUES_URL, LICENSE_URL } from '../src/ui/about';

describe('a name as APA writes it', () => {
  it('is the family name, then the initials of the given names', () => {
    expect(apaName('Peiyuan Xiao')).toBe('Xiao, P.');
    expect(apaName('  Anna   Maria Rossi ')).toBe('Rossi, A. M.');
    expect(apaName('Jean-Paul Martin')).toBe('Martin, J.-P.');
    expect(apaName('P. Y. Xiao')).toBe('Xiao, P. Y.');
    expect(apaName('Plato')).toBe('Plato');
    expect(apaName('')).toBe('');
  });

  it('joins two authors and more with a comma and an ampersand', () => {
    expect(apaAuthors(['Peiyuan Xiao'])).toBe('Xiao, P.');
    expect(apaAuthors(['Peiyuan Xiao', 'Anna Rossi'])).toBe('Xiao, P., & Rossi, A.');
    expect(apaAuthors(['Peiyuan Xiao', 'Anna Rossi', 'Jean Martin'])).toBe('Xiao, P., Rossi, A., & Martin, J.');
  });
});

describe('the names to cite, from CITATION.cff', () => {
  const cff = [
    'cff-version: 1.2.0',
    'authors:',
    '  - family-names: Xiao',
    '    given-names: Peiyuan',
    '    email: someone@example.org',
    '  - given-names: "Ben"',
    '    family-names: Marwick',
    '    orcid: "https://orcid.org/0000-0001-7879-4531"',
    'preferred-citation:',
    '  type: software',
    '  authors:',
    '    - family-names: Xiao',
    '      given-names: "P. Y."',
    '      orcid: "https://orcid.org/0009-0000-9733-5875"',
    '    - given-names: Anna',
    "      family-names: 'Rossi'",
    '  version: 0.1.0',
    'keywords:',
    '  - family-names: Not an author',
  ].join('\r\n');

  it('are the preferred citation\'s authors, given names first, in order', () => {
    expect(cffCitationAuthors(cff)).toEqual(['P. Y. Xiao', 'Anna Rossi']);
    expect(apaAuthors(cffCitationAuthors(cff))).toBe('Xiao, P. Y., & Rossi, A.');
  });

  it('are none without a preferred citation', () => {
    expect(cffCitationAuthors('authors:\n  - family-names: Xiao\n    given-names: Peiyuan\n')).toEqual([]);
  });

  it('to show are the top-level authors, in order, and not those of the preferred citation', () => {
    expect(cffAuthors(cff)).toEqual(['Peiyuan Xiao', 'Ben Marwick']);
  });

  it('to show are none without a list of authors', () => {
    expect(cffAuthors('cff-version: 1.2.0\ntitle: LithicAnalyst\n')).toEqual([]);
  });
});

describe('the DOI to cite, from CITATION.cff', () => {
  it('is the preferred citation\'s, as written, before the top-level one', () => {
    const cff = ['doi: 10.5281/zenodo.1', 'preferred-citation:', '  type: software', '  authors:', '    - family-names: Xiao', '  doi: "10.5281/zenodo.2"', 'keywords:', '  - x'].join('\r\n');
    expect(cffCitationDoi(cff)).toBe('10.5281/zenodo.2');
  });

  it('is the top-level one when the preferred citation has none', () => {
    expect(cffCitationDoi('doi: 10.5281/zenodo.1\npreferred-citation:\n  type: software\n  url: "https://example.org"\n')).toBe('10.5281/zenodo.1');
  });

  it('is none without a DOI', () => {
    expect(cffCitationDoi('cff-version: 1.2.0\npreferred-citation:\n  type: software\n')).toBeNull();
  });
});

describe('the reference', () => {
  const source = { authors: ['Peiyuan Xiao'], year: 2026, version: '0.1.0', url: 'https://github.com/PeiyuanXiao/LithicAnalyst' };

  it('is APA software: author, year, title, version, kind, publisher, address', () => {
    expect(apaCitation(source)).toBe('Xiao, P. (2026). LithicAnalyst (Version 0.1.0) [Computer software]. GitHub. https://github.com/PeiyuanXiao/LithicAnalyst');
  });

  it('gives the DOI on Zenodo in place of the repository when there is one', () => {
    expect(apaCitation({ ...source, doi: '10.5281/zenodo.24069150' })).toBe('Xiao, P. (2026). LithicAnalyst (Version 0.1.0) [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.24069150');
    expect(apaCitation({ ...source, doi: null })).toBe(apaCitation(source));
  });

  it('comes in three parts, the title alone in the middle (for italics)', () => {
    const p = apaCitationParts(source);
    expect(p.title).toBe('LithicAnalyst');
    expect(p.before + p.title + p.after).toBe(apaCitation(source));
  });
});

describe('what the program says of itself', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
    license: string;
    author: { name: string; email: string };
    repository: { url: string };
  };
  const copyright = /Copyright \(c\) (.+)/.exec(readFileSync(new URL('../LICENSE', import.meta.url), 'utf8'))?.[1].trim();
  const repository = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');

  it('comes from package.json and LICENSE, and names the author in the licence', () => {
    expect(copyright).toContain(pkg.author.name);
    expect(creditLine()).toBe(`© ${copyright} · ${pkg.license} License`);
    expect(ISSUES_URL).toBe(`${repository}/issues`);
    expect(LICENSE_URL).toBe(`${repository}/blob/main/LICENSE`);
  });

  it('is what the exports\' manifest carries, with this version\'s reference', () => {
    const cff = readFileSync(new URL('../CITATION.cff', import.meta.url), 'utf8');
    expect(appInfo()).toEqual({ name: 'LithicAnalyst', version: __APP_VERSION__, author: cffAuthors(cff).join(', '), license: pkg.license, repository, citation: citation() });
    expect(citation()).toBe(apaCitation({ authors: cffCitationAuthors(cff), year: new Date().getFullYear(), version: __APP_VERSION__, url: repository, doi: cffCitationDoi(cff) }));
    // Zenodo's concept DOI, the same at the top of CITATION.cff and in its preferred citation
    expect(cffCitationDoi(cff)).toMatch(/^10\.5281\/zenodo\.\d+$/);
    expect(/^doi: *(\S+)/m.exec(cff)?.[1]).toBe(cffCitationDoi(cff));
    expect(citation().endsWith(`Zenodo. https://doi.org/${cffCitationDoi(cff)}`)).toBe(true);
    // the authors' own way of being cited
    expect(citation().startsWith(`Xiao, P. Y., & Marwick, B. (${new Date().getFullYear()}). LithicAnalyst`)).toBe(true);
  });

  it('is what CITATION.cff says: a new version is written there too', () => {
    const cff = readFileSync(new URL('../CITATION.cff', import.meta.url), 'utf8');
    const field = (key: string) => new RegExp(`^ *-? *${key}: *"?([^"\\r\\n]+)"?\\s*$`, 'm').exec(cff)?.[1].trim();
    expect(field('version')).toBe(pkg.version);
    expect(field('license')).toBe(pkg.license);
    expect(field('repository-code')).toBe(repository);
    expect(`${field('given-names')} ${field('family-names')}`).toBe(pkg.author.name);
    expect(field('email')).toBe(pkg.author.email);
    // the preferred citation names the same version and address
    const preferred = cff.slice(cff.search(/^preferred-citation:/m));
    expect(/^ +version: *"?([^"\r\n]+)"?\s*$/m.exec(preferred)?.[1].trim()).toBe(pkg.version);
    expect(/^ +url: *"?([^"\r\n]+)"?\s*$/m.exec(preferred)?.[1].trim()).toBe(repository);
  });
});
