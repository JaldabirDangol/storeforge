// Generated from the Stitch screen "Himal Homepage"; markup, classes and copy are the design's own.
export function MobileDesign() {
  return (
    <>
      <div className={'bg-light-primary text-light-on-primary px-md py-sm text-center'}>
        <p className={'font-mono text-mono-sm text-light-on-primary'}>
          {' Free Kathmandu Valley delivery over Rs 3,000 '}
        </p>
      </div>
      <header
        className={'sticky top-0 z-40 bg-light-surface border-b border-light-outline-variant'}
      >
        <div className={'px-md h-16 flex items-center justify-between gap-sm'}>
          <div className={'flex items-center gap-sm'}>
            <button
              id={'m-menu-toggle'}
              type={'button'}
              data-action="toggleMobileMenu"
              aria-label={'Open navigation menu'}
              aria-expanded={'false'}
              className={
                'inline-flex items-center justify-center w-10 h-10 text-light-on-surface rounded-sm border border-light-outline-variant cursor-pointer'
              }
            >
              <span className={'material-symbols-outlined text-title-lg'} aria-hidden={'true'}>
                <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                  <path d="M120-240v-60h720v60H120Zm0-210v-60h720v60H120Zm0-210v-60h720v60H120Z" />
                </svg>
              </span>
            </button>
            <a href={'#m-top'} className={'flex items-center gap-xs'}>
              <svg
                width={'20'}
                height={'20'}
                viewBox={'0 0 24 24'}
                fill={'none'}
                aria-hidden={'true'}
                className={'text-light-primary'}
              >
                <path
                  d={'M3 19L10.5 6L15 13.5L17.5 9.5L21 19H3Z'}
                  stroke={'currentColor'}
                  strokeWidth={'1.75'}
                  strokeLinejoin={'miter'}
                />
              </svg>
              <span className={'font-headline text-headline-md text-light-primary tracking-tight'}>
                {'HIMAL'}
              </span>
            </a>
          </div>
          <div className={'flex items-center gap-xs'}>
            <button
              type={'button'}
              data-action="toggleSearchBar"
              aria-label={'Search catalog'}
              className={
                'inline-flex items-center justify-center w-10 h-10 text-light-on-surface rounded-sm cursor-pointer'
              }
            >
              <span className={'material-symbols-outlined text-title-lg'} aria-hidden={'true'}>
                <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                  <path d="M796-121 533-384q-30 26-70 40.5T378-329q-108 0-183-75t-75-181q0-106 75-181t182-75q106 0 180.5 75T632-585q0 43-14 83t-42 75l264 262-44 44ZM377-389q81 0 138-57.5T572-585q0-81-57-138.5T377-781q-82 0-139.5 57.5T180-585q0 81 57.5 138.5T377-389Z" />
                </svg>
              </span>
            </button>
            <button
              type={'button'}
              aria-label={'Account'}
              className={
                'inline-flex items-center justify-center w-10 h-10 text-light-on-surface rounded-sm cursor-pointer'
              }
            >
              <span className={'material-symbols-outlined text-title-lg'} aria-hidden={'true'}>
                <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                  <path d="M372-523q-42-42-42-108t42-108q42-42 108-42t108 42q42 42 42 108t-42 108q-42 42-108 42t-108-42ZM160-160v-94q0-38 19-65t49-41q67-30 128.5-45T480-420q62 0 123 15.5T731-360q31 14 50 41t19 65v94H160Zm60-60h520v-34q0-16-9.5-30.5T707-306q-64-31-117-42.5T480-360q-57 0-111 11.5T252-306q-14 7-23 21.5t-9 30.5v34Zm324.5-346.5Q570-592 570-631t-25.5-64.5Q519-721 480-721t-64.5 25.5Q390-670 390-631t25.5 64.5Q441-541 480-541t64.5-25.5ZM480-631Zm0 411Z" />
                </svg>
              </span>
            </button>
            <button
              id={'m-mobile-bag-button'}
              type={'button'}
              aria-label={'Shopping bag with 2 items'}
              className={
                'inline-flex items-center gap-xs px-sm py-sm bg-light-primary text-light-on-primary rounded-sm cursor-pointer'
              }
            >
              <span className={'material-symbols-outlined text-title-md'} aria-hidden={'true'}>
                <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                  <path d="M220-80q-24 0-42-18t-18-42v-520q0-24 18-42t42-18h110v-10q0-63 43.5-106.5T480-880q63 0 106.5 43.5T630-730v10h110q24 0 42 18t18 42v520q0 24-18 42t-42 18H220Zm0-60h520v-520H630v90q0 12.75-8.68 21.37-8.67 8.63-21.5 8.63-12.82 0-21.32-8.63-8.5-8.62-8.5-21.37v-90H390v90q0 12.75-8.68 21.37-8.67 8.63-21.5 8.63-12.82 0-21.32-8.63-8.5-8.62-8.5-21.37v-90H220v520Zm170-580h180v-10q0-38-26-64t-64-26q-38 0-64 26t-26 64v10ZM220-140v-520 520Z" />
                </svg>
              </span>
              <span id={'m-mobile-bag-count'} className={'font-mono text-mono-sm tabular-nums'}>
                {'2'}
              </span>
            </button>
          </div>
        </div>
        <div
          id={'m-mobile-search-drawer'}
          className={'px-md pb-md border-t border-light-outline-variant bg-light-surface'}
          hidden
        >
          <label className={'relative flex items-center w-full mt-sm'}>
            <span className={'sr-only'}>{'Search catalog'}</span>
            <span
              className={
                'material-symbols-outlined absolute left-md text-title-md text-light-on-surface-variant pointer-events-none'
              }
              aria-hidden={'true'}
            >
              <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                <path d="M796-121 533-384q-30 26-70 40.5T378-329q-108 0-183-75t-75-181q0-106 75-181t182-75q106 0 180.5 75T632-585q0 43-14 83t-42 75l264 262-44 44ZM377-389q81 0 138-57.5T572-585q0-81-57-138.5T377-781q-82 0-139.5 57.5T180-585q0 81 57.5 138.5T377-389Z" />
              </svg>
            </span>
            <input
              type={'search'}
              placeholder={'Search knitwear, ceramics, tea...'}
              className={
                'w-full pl-2xl pr-md py-sm bg-light-surface-container-low text-light-on-surface placeholder:text-light-on-surface-variant border border-light-outline-variant rounded-sm font-body text-body-md focus:bg-light-surface-container-lowest focus:border-light-primary focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none'
              }
            />
          </label>
        </div>
        <nav
          id={'m-mobile-menu-drawer'}
          aria-label={'Mobile categories'}
          className={
            'px-md py-md border-t border-light-outline-variant bg-light-surface-container-lowest flex flex-col gap-xs'
          }
          hidden
        >
          <a
            href={'#m-categories'}
            data-action="toggleMobileMenu"
            className={
              'py-sm border-b border-light-outline-variant font-title text-title-md text-light-on-surface flex items-center justify-between'
            }
          >
            <span>{'Clothing'}</span>
            <span
              className={'material-symbols-outlined text-title-md text-light-on-surface-variant'}
              aria-hidden={'true'}
            >
              <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                <path d="M530-481 332-679l43-43 241 241-241 241-43-43 198-198Z" />
              </svg>
            </span>
          </a>
          <a
            href={'#m-categories'}
            data-action="toggleMobileMenu"
            className={
              'py-sm border-b border-light-outline-variant font-title text-title-md text-light-on-surface flex items-center justify-between'
            }
          >
            <span>{'Home & Living'}</span>
            <span
              className={'material-symbols-outlined text-title-md text-light-on-surface-variant'}
              aria-hidden={'true'}
            >
              <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                <path d="M530-481 332-679l43-43 241 241-241 241-43-43 198-198Z" />
              </svg>
            </span>
          </a>
          <a
            href={'#m-categories'}
            data-action="toggleMobileMenu"
            className={
              'py-sm border-b border-light-outline-variant font-title text-title-md text-light-on-surface flex items-center justify-between'
            }
          >
            <span>{'Footwear'}</span>
            <span
              className={'material-symbols-outlined text-title-md text-light-on-surface-variant'}
              aria-hidden={'true'}
            >
              <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                <path d="M530-481 332-679l43-43 241 241-241 241-43-43 198-198Z" />
              </svg>
            </span>
          </a>
          <a
            href={'#m-categories'}
            data-action="toggleMobileMenu"
            className={
              'py-sm border-b border-light-outline-variant font-title text-title-md text-light-on-surface flex items-center justify-between'
            }
          >
            <span>{'Accessories & Kitchen'}</span>
            <span
              className={'material-symbols-outlined text-title-md text-light-on-surface-variant'}
              aria-hidden={'true'}
            >
              <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                <path d="M530-481 332-679l43-43 241 241-241 241-43-43 198-198Z" />
              </svg>
            </span>
          </a>
          <a
            href={'#m-trending'}
            data-action="toggleMobileMenu"
            className={
              'py-sm font-title text-title-md text-light-on-surface flex items-center justify-between'
            }
          >
            <span>{'Stationery, Beauty & Tea'}</span>
            <span
              className={'material-symbols-outlined text-title-md text-light-on-surface-variant'}
              aria-hidden={'true'}
            >
              <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                <path d="M530-481 332-679l43-43 241 241-241 241-43-43 198-198Z" />
              </svg>
            </span>
          </a>
        </nav>
      </header>
      <main id={'m-top'} className={'flex-1'}>
        <section
          className={
            'relative w-full min-h-[480px] bg-light-primary overflow-hidden flex items-end'
          }
        >
          <img
            src={'/home/hero_editorial.webp'}
            alt={'Minimalist showroom with stoneware and merino knitwear'}
            className={'absolute inset-0 w-full h-full object-cover'}
            loading="lazy"
          />
          <div
            className={
              'absolute inset-0 bg-gradient-to-t from-light-primary/95 via-light-primary/75 to-light-primary/25'
            }
          ></div>
          <div className={'relative z-10 w-full px-md py-xl flex flex-col gap-md'}>
            <span
              className={'font-mono text-mono-sm text-light-on-primary uppercase tracking-widest'}
            >
              {'Autumn / Winter 2026'}
            </span>
            <h1
              className={'font-headline text-display-lg-mobile text-light-on-primary text-balance'}
            >
              {' Objects made to outlast the season. '}
            </h1>
            <p className={'font-body text-body-md text-light-inverse-on-surface text-pretty'}>
              {
                ' Himalayan merino, Patan stoneware, and botanical essentials crafted for daily rituals. '
              }
            </p>
            <div className={'pt-xs flex flex-col gap-sm'}>
              <a
                href={'#m-trending'}
                className={
                  'inline-flex items-center justify-center w-full py-md bg-light-surface-container-lowest text-light-primary rounded-sm font-label text-label-lg'
                }
              >
                <span>{'Shop New Arrivals'}</span>
              </a>
              <a
                href={'#m-categories'}
                className={
                  'inline-flex items-center justify-center w-full py-md bg-transparent text-light-on-primary rounded-sm border border-light-on-primary/50 font-label text-label-lg'
                }
              >
                <span>{'Explore Departments'}</span>
              </a>
            </div>
          </div>
        </section>
        <section id={'m-categories'} className={'px-md py-2xl'}>
          <div
            className={
              'flex items-baseline justify-between mb-lg border-b border-light-outline-variant pb-md'
            }
          >
            <div>
              <span className={'font-mono text-mono-sm text-light-secondary uppercase'}>
                {'Departments'}
              </span>
              <h2 className={'font-headline text-headline-lg-mobile text-light-on-surface mt-xs'}>
                {'Browse by category'}
              </h2>
            </div>
          </div>
          <div className={'grid grid-cols-2 gap-md'}>
            <a
              href={'#m-trending'}
              className={
                'block bg-light-surface-container-lowest border border-light-outline-variant'
              }
            >
              <div className={'aspect-[3/4] w-full overflow-hidden bg-light-surface-container'}>
                <img
                  src={'/home/cat_clothing.webp'}
                  alt={'Clothing'}
                  className={'w-full h-full object-cover'}
                  loading="lazy"
                />
              </div>
              <div
                className={
                  'p-sm flex items-center justify-between border-t border-light-outline-variant'
                }
              >
                <span className={'font-title text-title-md text-light-on-surface'}>
                  {'Clothing'}
                </span>
                <span
                  className={'font-mono text-mono-sm text-light-on-surface-variant tabular-nums'}
                >
                  {'48'}
                </span>
              </div>
            </a>
            <a
              href={'#m-trending'}
              className={
                'block bg-light-surface-container-lowest border border-light-outline-variant'
              }
            >
              <div className={'aspect-[3/4] w-full overflow-hidden bg-light-surface-container'}>
                <img
                  src={'/home/cat_home.webp'}
                  alt={'Home'}
                  className={'w-full h-full object-cover'}
                  loading="lazy"
                />
              </div>
              <div
                className={
                  'p-sm flex items-center justify-between border-t border-light-outline-variant'
                }
              >
                <span className={'font-title text-title-md text-light-on-surface'}>{'Home'}</span>
                <span
                  className={'font-mono text-mono-sm text-light-on-surface-variant tabular-nums'}
                >
                  {'36'}
                </span>
              </div>
            </a>
            <a
              href={'#m-collections'}
              className={
                'block bg-light-surface-container-lowest border border-light-outline-variant'
              }
            >
              <div className={'aspect-[3/4] w-full overflow-hidden bg-light-surface-container'}>
                <img
                  src={'/home/cat_footwear.webp'}
                  alt={'Footwear'}
                  className={'w-full h-full object-cover'}
                  loading="lazy"
                />
              </div>
              <div
                className={
                  'p-sm flex items-center justify-between border-t border-light-outline-variant'
                }
              >
                <span className={'font-title text-title-md text-light-on-surface'}>
                  {'Footwear'}
                </span>
                <span
                  className={'font-mono text-mono-sm text-light-on-surface-variant tabular-nums'}
                >
                  {'22'}
                </span>
              </div>
            </a>
            <a
              href={'#m-trending'}
              className={
                'block bg-light-surface-container-lowest border border-light-outline-variant'
              }
            >
              <div className={'aspect-[3/4] w-full overflow-hidden bg-light-surface-container'}>
                <img
                  src={'/home/cat_kitchen.webp'}
                  alt={'Kitchen'}
                  className={'w-full h-full object-cover'}
                  loading="lazy"
                />
              </div>
              <div
                className={
                  'p-sm flex items-center justify-between border-t border-light-outline-variant'
                }
              >
                <span className={'font-title text-title-md text-light-on-surface'}>
                  {'Kitchen'}
                </span>
                <span
                  className={'font-mono text-mono-sm text-light-on-surface-variant tabular-nums'}
                >
                  {'29'}
                </span>
              </div>
            </a>
          </div>
          <div className={'grid grid-cols-2 gap-sm mt-md'}>
            <a
              href={'#m-trending'}
              className={
                'p-sm bg-light-surface-container-low border border-light-outline-variant rounded-sm font-label text-label-md text-light-on-surface flex items-center justify-between'
              }
            >
              <span>{'Accessories'}</span>
              <span className={'material-symbols-outlined text-title-md'} aria-hidden={'true'}>
                <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                  <path d="M686-450H160v-60h526L438-758l42-42 320 320-320 320-42-42 248-248Z" />
                </svg>
              </span>
            </a>
            <a
              href={'#m-trending'}
              className={
                'p-sm bg-light-surface-container-low border border-light-outline-variant rounded-sm font-label text-label-md text-light-on-surface flex items-center justify-between'
              }
            >
              <span>{'Beauty & Tea'}</span>
              <span className={'material-symbols-outlined text-title-md'} aria-hidden={'true'}>
                <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                  <path d="M686-450H160v-60h526L438-758l42-42 320 320-320 320-42-42 248-248Z" />
                </svg>
              </span>
            </a>
          </div>
        </section>
        <section
          id={'m-trending'}
          className={
            'bg-light-surface-container-lowest border-y border-light-outline-variant px-md py-2xl'
          }
        >
          <div className={'flex items-end justify-between mb-lg'}>
            <div>
              <span className={'font-mono text-mono-sm text-light-secondary uppercase'}>
                {'Curated'}
              </span>
              <h2 className={'font-headline text-headline-lg-mobile text-light-on-surface mt-xs'}>
                {'Trending now'}
              </h2>
            </div>
            <a
              href={'#m-collections'}
              className={'font-label text-label-md text-light-primary underline underline-offset-4'}
            >
              {'View all'}
            </a>
          </div>
          <div className={'grid grid-cols-2 gap-md items-stretch'}>
            <article className={'flex flex-col h-full'}>
              <div
                className={
                  'relative aspect-[3/4] w-full bg-light-surface-container-low overflow-hidden'
                }
              >
                <img
                  src={'/home/prod_sweater.webp'}
                  alt={'Mustang Merino Crewneck'}
                  className={'w-full h-full object-cover'}
                  loading="lazy"
                />
                <button
                  type={'button'}
                  data-action="addMobileBag"
                  data-arg={'Merino Crewneck'}
                  aria-label={'Quick add Mustang Merino Crewneck'}
                  className={
                    'absolute bottom-sm right-sm w-9 h-9 bg-light-surface-container-lowest text-light-primary border border-light-outline-variant rounded-sm flex items-center justify-center cursor-pointer'
                  }
                >
                  <span className={'material-symbols-outlined text-title-md'} aria-hidden={'true'}>
                    <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                      <path d="M450-450H200v-60h250v-250h60v250h250v60H510v250h-60v-250Z" />
                    </svg>
                  </span>
                </button>
              </div>
              <div className={'pt-sm flex flex-col gap-xs'}>
                <h3 className={'font-title text-title-md text-light-on-surface'}>
                  {'Merino Crewneck'}
                </h3>
                <span className={'font-mono text-mono-md text-light-on-surface tabular-nums'}>
                  {'Rs 6,400'}
                </span>
                <span
                  className={'font-mono text-mono-sm text-light-on-surface-variant tabular-nums'}
                >
                  {'4.9 ★ (42)'}
                </span>
              </div>
            </article>
            <article className={'flex flex-col h-full'}>
              <div
                className={
                  'relative aspect-[3/4] w-full bg-light-surface-container-low overflow-hidden'
                }
              >
                <img
                  src={'/home/prod_ceramic_set.webp'}
                  alt={'Patan Stoneware Tea Set'}
                  className={'w-full h-full object-cover'}
                  loading="lazy"
                />
                <span
                  className={
                    'absolute top-sm left-sm px-xs py-xs bg-light-secondary text-light-on-secondary rounded-sm font-mono text-mono-sm uppercase'
                  }
                >
                  {'-15%'}
                </span>
                <button
                  type={'button'}
                  data-action="addMobileBag"
                  data-arg={'Patan Tea Set'}
                  aria-label={'Quick add Patan Stoneware Tea Set'}
                  className={
                    'absolute bottom-sm right-sm w-9 h-9 bg-light-surface-container-lowest text-light-primary border border-light-outline-variant rounded-sm flex items-center justify-center cursor-pointer'
                  }
                >
                  <span className={'material-symbols-outlined text-title-md'} aria-hidden={'true'}>
                    <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                      <path d="M450-450H200v-60h250v-250h60v250h250v60H510v250h-60v-250Z" />
                    </svg>
                  </span>
                </button>
              </div>
              <div className={'pt-sm flex flex-col gap-xs'}>
                <h3 className={'font-title text-title-md text-light-on-surface'}>
                  {'Patan Tea Set'}
                </h3>
                <span className={'font-mono text-mono-md text-light-secondary tabular-nums'}>
                  {'Rs 3,570'}
                </span>
                <span
                  className={'font-mono text-mono-sm text-light-on-surface-variant tabular-nums'}
                >
                  {'4.8 ★ (67)'}
                </span>
              </div>
            </article>
            <article className={'flex flex-col h-full'}>
              <div
                className={
                  'relative aspect-[3/4] w-full bg-light-surface-container-low overflow-hidden'
                }
              >
                <img
                  src={'/home/prod_serum.webp'}
                  alt={'Seabuckthorn Facial Oil'}
                  className={'w-full h-full object-cover'}
                  loading="lazy"
                />
                <button
                  type={'button'}
                  data-action="addMobileBag"
                  data-arg={'Seabuckthorn Oil'}
                  aria-label={'Quick add Seabuckthorn Facial Oil'}
                  className={
                    'absolute bottom-sm right-sm w-9 h-9 bg-light-surface-container-lowest text-light-primary border border-light-outline-variant rounded-sm flex items-center justify-center cursor-pointer'
                  }
                >
                  <span className={'material-symbols-outlined text-title-md'} aria-hidden={'true'}>
                    <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                      <path d="M450-450H200v-60h250v-250h60v250h250v60H510v250h-60v-250Z" />
                    </svg>
                  </span>
                </button>
              </div>
              <div className={'pt-sm flex flex-col gap-xs'}>
                <h3 className={'font-title text-title-md text-light-on-surface'}>
                  {'Seabuckthorn Oil'}
                </h3>
                <span className={'font-mono text-mono-md text-light-on-surface tabular-nums'}>
                  {'Rs 2,450'}
                </span>
                <span
                  className={'font-mono text-mono-sm text-light-on-surface-variant tabular-nums'}
                >
                  {'5.0 ★ (19)'}
                </span>
              </div>
            </article>
            <article className={'flex flex-col h-full'}>
              <div
                className={
                  'relative aspect-[3/4] w-full bg-light-surface-container-low overflow-hidden'
                }
              >
                <img
                  src={'/home/prod_notebook.webp'}
                  alt={'Linen Field Notebook'}
                  className={'w-full h-full object-cover'}
                  loading="lazy"
                />
                <button
                  type={'button'}
                  data-action="addMobileBag"
                  data-arg={'Linen Notebook'}
                  aria-label={'Quick add Linen Field Notebook'}
                  className={
                    'absolute bottom-sm right-sm w-9 h-9 bg-light-surface-container-lowest text-light-primary border border-light-outline-variant rounded-sm flex items-center justify-center cursor-pointer'
                  }
                >
                  <span className={'material-symbols-outlined text-title-md'} aria-hidden={'true'}>
                    <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                      <path d="M450-450H200v-60h250v-250h60v250h250v60H510v250h-60v-250Z" />
                    </svg>
                  </span>
                </button>
              </div>
              <div className={'pt-sm flex flex-col gap-xs'}>
                <h3 className={'font-title text-title-md text-light-on-surface'}>
                  {'Linen Notebook'}
                </h3>
                <span className={'font-mono text-mono-md text-light-on-surface tabular-nums'}>
                  {'Rs 1,650'}
                </span>
                <span
                  className={'font-mono text-mono-sm text-light-on-surface-variant tabular-nums'}
                >
                  {'4.7 ★ (31)'}
                </span>
              </div>
            </article>
          </div>
        </section>
        <section className={'px-md py-2xl'}>
          <div className={'border border-light-outline-variant bg-light-surface-container-lowest'}>
            <div className={'aspect-[16/10] w-full overflow-hidden bg-light-surface-container'}>
              <img
                src={'/home/campaign_monsoon.webp'}
                alt={'The Highland Rain Archive trench coat'}
                className={'w-full h-full object-cover'}
                loading="lazy"
              />
            </div>
            <div className={'p-lg flex flex-col gap-md'}>
              <span className={'font-mono text-mono-sm text-light-secondary uppercase'}>
                {'Editorial Capsule · 04'}
              </span>
              <h2 className={'font-headline text-headline-lg-mobile text-light-on-surface'}>
                {' The Highland Rain Archive '}
              </h2>
              <p className={'font-body text-body-md text-light-on-surface-variant'}>
                {' Seam-sealed organic cotton gabardine engineered for sudden valley downpours. '}
              </p>
              <a
                href={'#m-collections'}
                className={
                  'inline-flex items-center justify-center w-full py-md bg-light-primary text-light-on-primary rounded-sm font-label text-label-lg'
                }
              >
                <span>{'Explore the Capsule'}</span>
              </a>
            </div>
          </div>
        </section>
        <section
          id={'m-collections'}
          className={
            'bg-light-surface-container-low border-t border-light-outline-variant px-md py-2xl'
          }
        >
          <div className={'flex flex-col gap-md mb-lg'}>
            <h2 className={'font-headline text-headline-lg-mobile text-light-on-surface'}>
              {'Best sellers'}
            </h2>
            <div className={'flex flex-col gap-md'}>
              <article
                className={
                  'bg-light-surface-container-lowest border border-light-outline-variant p-md flex gap-md items-center'
                }
              >
                <img
                  src={'/home/prod_sneaker.webp'}
                  alt={'Chalk Canvas Trainer'}
                  className={'w-20 h-24 object-cover bg-light-surface-container shrink-0'}
                  loading="lazy"
                />
                <div className={'flex-1 min-w-0 flex flex-col gap-xs'}>
                  <span className={'font-mono text-mono-sm text-light-secondary uppercase'}>
                    {'Footwear'}
                  </span>
                  <h3 className={'font-title text-title-md text-light-on-surface'}>
                    {'Chalk Canvas Trainer'}
                  </h3>
                  <span className={'font-mono text-mono-md text-light-on-surface tabular-nums'}>
                    {'Rs 7,800'}
                  </span>
                </div>
                <button
                  type={'button'}
                  data-action="addMobileBag"
                  data-arg={'Chalk Canvas Trainer'}
                  aria-label={'Add Chalk Canvas Trainer'}
                  className={
                    'w-10 h-10 bg-light-primary text-light-on-primary rounded-sm flex items-center justify-center shrink-0 cursor-pointer'
                  }
                >
                  <span className={'material-symbols-outlined text-title-md'} aria-hidden={'true'}>
                    <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                      <path d="M465-613v-123H341v-60h124v-123h60v123h123v60H525v123h-60ZM239-101.21q-21-21.21-21-51T239.21-203q21.21-21 51-21T341-202.79q21 21.21 21 51T340.79-101q-21.21 21-51 21T239-101.21Zm404 0q-21-21.21-21-51T643.21-203q21.21-21 51-21T745-202.79q21 21.21 21 51T744.79-101q-21.21 21-51 21T643-101.21ZM62-820v-60h116l170 364h287.71L796-796h67L701-493q-11 19-28.56 30.5T634-451H331l-56 104h491v60H284q-37.66 0-57.33-30T224-378l64-118-148-324H62Z" />
                    </svg>
                  </span>
                </button>
              </article>
              <article
                className={
                  'bg-light-surface-container-lowest border border-light-outline-variant p-md flex gap-md items-center'
                }
              >
                <img
                  src={'/home/prod_tea_tin.webp'}
                  alt={'Ilam First-Flush Oolong'}
                  className={'w-20 h-24 object-cover bg-light-surface-container shrink-0'}
                  loading="lazy"
                />
                <div className={'flex-1 min-w-0 flex flex-col gap-xs'}>
                  <span className={'font-mono text-mono-sm text-light-secondary uppercase'}>
                    {'Food & Tea'}
                  </span>
                  <h3 className={'font-title text-title-md text-light-on-surface'}>
                    {'Ilam Oolong Tin'}
                  </h3>
                  <span className={'font-mono text-mono-md text-light-on-surface tabular-nums'}>
                    {'Rs 1,250'}
                  </span>
                </div>
                <button
                  type={'button'}
                  data-action="addMobileBag"
                  data-arg={'Ilam Oolong Tin'}
                  aria-label={'Add Ilam Oolong Tin'}
                  className={
                    'w-10 h-10 bg-light-primary text-light-on-primary rounded-sm flex items-center justify-center shrink-0 cursor-pointer'
                  }
                >
                  <span className={'material-symbols-outlined text-title-md'} aria-hidden={'true'}>
                    <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                      <path d="M465-613v-123H341v-60h124v-123h60v123h123v60H525v123h-60ZM239-101.21q-21-21.21-21-51T239.21-203q21.21-21 51-21T341-202.79q21 21.21 21 51T340.79-101q-21.21 21-51 21T239-101.21Zm404 0q-21-21.21-21-51T643.21-203q21.21-21 51-21T745-202.79q21 21.21 21 51T744.79-101q-21.21 21-51 21T643-101.21ZM62-820v-60h116l170 364h287.71L796-796h67L701-493q-11 19-28.56 30.5T634-451H331l-56 104h491v60H284q-37.66 0-57.33-30T224-378l64-118-148-324H62Z" />
                    </svg>
                  </span>
                </button>
              </article>
            </div>
          </div>
        </section>
        <section className={'bg-light-surface border-y border-light-outline-variant px-md py-xl'}>
          <div className={'grid grid-cols-2 gap-lg'}>
            <div className={'flex flex-col gap-xs'}>
              <span
                className={'material-symbols-outlined text-title-lg text-light-primary'}
                aria-hidden={'true'}
              >
                <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                  <path d="M140.5-195.42Q106-229.83 106-279H40v-461q0-24 18-42t42-18h579v167h105l136 181v173h-71q0 49.17-34.38 83.58Q780.24-161 731.12-161t-83.62-34.42Q613-229.83 613-279H342q0 49-34.38 83.5t-83.5 34.5q-49.12 0-83.62-34.42ZM265-238q17-17 17-41t-17-41q-17-17-41-17t-41 17q-17 17-17 41t17 41q17 17 41 17t41-17ZM100-339h22q17-27 43.04-43t58-16q31.96 0 58.46 16.5T325-339h294v-401H100v401Zm672 101q17-17 17-41t-17-41q-17-17-41-17t-41 17q-17 17-17 41t17 41q17 17 41 17t41-17Zm-93-187h186L754-573h-75v148ZM360-529Z" />
                </svg>
              </span>
              <h3 className={'font-title text-title-md text-light-on-surface'}>
                {'Same-Day Valley'}
              </h3>
              <p className={'font-body text-body-md text-light-on-surface-variant'}>
                {'Free over Rs 3,000'}
              </p>
            </div>
            <div className={'flex flex-col gap-xs'}>
              <span
                className={'material-symbols-outlined text-title-lg text-light-primary'}
                aria-hidden={'true'}
              >
                <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                  <path d="m479-333 43-43-74-74h182v-60H448l74-74-43-43-147 147 147 147ZM180-120q-24.75 0-42.37-17.63Q120-155.25 120-180v-600q0-24.75 17.63-42.38Q155.25-840 180-840h205q5-35 32-57.5t63-22.5q36 0 63 22.5t32 57.5h205q24.75 0 42.38 17.62Q840-804.75 840-780v600q0 24.75-17.62 42.37Q804.75-120 780-120H180Zm0-60h600v-600H180v600Zm324.5-627.5Q515-818 515-832t-10.5-24.5Q494-867 480-867t-24.5 10.5Q445-846 445-832t10.5 24.5Q466-797 480-797t24.5-10.5ZM180-180v-600 600Z" />
                </svg>
              </span>
              <h3 className={'font-title text-title-md text-light-on-surface'}>
                {'30-Day Returns'}
              </h3>
              <p className={'font-body text-body-md text-light-on-surface-variant'}>
                {'Doorstep pickup'}
              </p>
            </div>
            <div className={'flex flex-col gap-xs'}>
              <span
                className={'material-symbols-outlined text-title-lg text-light-primary'}
                aria-hidden={'true'}
              >
                <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                  <path d="m346-60-76-130-151-31 17-147-96-112 96-111-17-147 151-31 76-131 134 62 134-62 77 131 150 31-17 147 96 111-96 112 17 147-150 31-77 130-134-62-134 62Zm27-79 107-45 110 45 67-100 117-30-12-119 81-92-81-94 12-119-117-28-69-100-108 45-110-45-67 100-117 28 12 119-81 94 81 92-12 121 117 28 70 100Zm107-341Zm-43 133 227-225-45-41-182 180-95-99-46 45 141 140Z" />
                </svg>
              </span>
              <h3 className={'font-title text-title-md text-light-on-surface'}>
                {'24 Local Makers'}
              </h3>
              <p className={'font-body text-body-md text-light-on-surface-variant'}>
                {'Direct provenance'}
              </p>
            </div>
            <div className={'flex flex-col gap-xs'}>
              <span
                className={'material-symbols-outlined text-title-lg text-light-primary'}
                aria-hidden={'true'}
              >
                <svg viewBox="0 -960 960 960" width="1em" height="1em" fill="currentColor">
                  <path d="M220-80q-24.75 0-42.37-17.63Q160-115.25 160-140v-434q0-24.75 17.63-42.38Q195.25-634 220-634h70v-96q0-78.85 55.61-134.42Q401.21-920 480.11-920q78.89 0 134.39 55.58Q670-808.85 670-730v96h70q24.75 0 42.38 17.62Q800-598.75 800-574v434q0 24.75-17.62 42.37Q764.75-80 740-80H220Zm0-60h520v-434H220v434Zm314.5-162.03Q557-324.06 557-355q0-30-22.67-54.5t-54.5-24.5q-31.83 0-54.33 24.5t-22.5 55q0 30.5 22.67 52.5t54.5 22q31.83 0 54.33-22.03ZM350-634h260v-96q0-54.17-37.88-92.08-37.88-37.92-92-37.92T388-822.08q-38 37.91-38 92.08v96ZM220-140v-434 434Z" />
                </svg>
              </span>
              <h3 className={'font-title text-title-md text-light-on-surface'}>{'Secure Pay'}</h3>
              <p className={'font-body text-body-md text-light-on-surface-variant'}>
                {'eSewa, Khalti, Visa'}
              </p>
            </div>
          </div>
        </section>
        <section className={'bg-light-surface-container-low px-md py-2xl'}>
          <div className={'flex flex-col gap-md'}>
            <span className={'font-mono text-mono-sm text-light-secondary uppercase'}>
              {'The Himal Dispatch'}
            </span>
            <h2 className={'font-headline text-headline-lg-mobile text-light-on-surface'}>
              {'10% off your first order.'}
            </h2>
            <form data-action="handleMobileSubscribe" className={'flex flex-col gap-sm'}>
              <input
                id={'m-mobile-email'}
                type={'email'}
                required
                placeholder={'you@domain.com'}
                className={
                  'w-full px-md py-md bg-light-surface-container-lowest text-light-on-surface placeholder:text-light-on-surface-variant border border-light-outline-variant rounded-sm font-body text-body-md focus:border-light-primary focus-visible:ring-2 focus-visible:ring-light-primary focus:outline-none'
                }
              />
              <button
                type={'submit'}
                className={
                  'w-full py-md bg-light-primary text-light-on-primary rounded-sm font-label text-label-lg cursor-pointer'
                }
              >
                <span>{'Subscribe'}</span>
              </button>
            </form>
            <p
              id={'m-mobile-sub-feedback'}
              className={'font-mono text-mono-sm text-light-secondary'}
              hidden
            >
              {'Welcome code sent to your inbox.'}
            </p>
          </div>
        </section>
      </main>
      <footer className={'bg-light-primary text-light-on-primary px-md py-2xl'}>
        <div className={'flex flex-col gap-xl'}>
          <div>
            <span className={'font-headline text-headline-md text-light-on-primary'}>
              {'HIMAL'}
            </span>
            <p className={'font-body text-body-md text-light-inverse-on-surface/80 mt-xs'}>
              {' Jhamsikhel, Lalitpur · Open Daily 10:00–20:00 '}
            </p>
          </div>
          <div className={'grid grid-cols-2 gap-lg border-y border-light-on-primary/15 py-lg'}>
            <div className={'flex flex-col gap-sm'}>
              <span className={'font-mono text-mono-sm text-light-on-primary-container uppercase'}>
                {'Shop'}
              </span>
              <a
                href={'#m-categories'}
                className={'font-body text-body-md text-light-on-primary/85'}
              >
                {'Clothing'}
              </a>
              <a
                href={'#m-categories'}
                className={'font-body text-body-md text-light-on-primary/85'}
              >
                {'Home & Living'}
              </a>
              <a
                href={'#m-categories'}
                className={'font-body text-body-md text-light-on-primary/85'}
              >
                {'Footwear'}
              </a>
            </div>
            <div className={'flex flex-col gap-sm'}>
              <span className={'font-mono text-mono-sm text-light-on-primary-container uppercase'}>
                {'Support'}
              </span>
              <a href={'#m-top'} className={'font-body text-body-md text-light-on-primary/85'}>
                {'Delivery & Returns'}
              </a>
              <a href={'#m-top'} className={'font-body text-body-md text-light-on-primary/85'}>
                {'Contact Studio'}
              </a>
              <a href={'#m-top'} className={'font-body text-body-md text-light-on-primary/85'}>
                {'Privacy Policy'}
              </a>
            </div>
          </div>
          <div className={'flex items-center justify-between'}>
            <span className={'font-mono text-mono-sm text-light-on-primary-container'}>
              {'© 2026 Himal Goods'}
            </span>
            <span className={'font-mono text-mono-sm text-light-on-primary-container'}>
              {'eSewa · Khalti · Visa'}
            </span>
          </div>
        </div>
      </footer>
    </>
  );
}
