## [0.6.0](https://github.com/civic-source/us-code-tracker/compare/v0.5.7...v0.6.0) (2026-05-13)


### Features

* add RSS feed for recent US Code updates ([#132](https://github.com/civic-source/us-code-tracker/issues/132)) ([#134](https://github.com/civic-source/us-code-tracker/issues/134)) ([50fb615](https://github.com/civic-source/us-code-tracker/commit/50fb615438fea5743eef83b79946fe969986528b))
* **ci:** migrate release flow to release-please ([#185](https://github.com/civic-source/us-code-tracker/issues/185)) ([a35f589](https://github.com/civic-source/us-code-tracker/commit/a35f589a358c453dff5b3f328d4b8aa5d0d76e26))
* cross-chapter navigation at section boundaries ([#130](https://github.com/civic-source/us-code-tracker/issues/130)) ([#133](https://github.com/civic-source/us-code-tracker/issues/133)) ([c9c2511](https://github.com/civic-source/us-code-tracker/commit/c9c2511b04425f45a38d39b1f50165a9f16198a4))
* **fetcher:** add CLI entry point and observability metrics ([#151](https://github.com/civic-source/us-code-tracker/issues/151), [#152](https://github.com/civic-source/us-code-tracker/issues/152)) ([#157](https://github.com/civic-source/us-code-tracker/issues/157)) ([7c2575e](https://github.com/civic-source/us-code-tracker/commit/7c2575eff8c699770b2217d678f6c95858ea13b0))
* **fetcher:** add historical release point enumeration and UX fixes ([#154](https://github.com/civic-source/us-code-tracker/issues/154)) ([0868c9b](https://github.com/civic-source/us-code-tracker/commit/0868c9b7f34d58acf0d9e5d96b6fbe72de89895a))
* Public Sans font + homepage hero redesign ([#137](https://github.com/civic-source/us-code-tracker/issues/137)) ([a62334d](https://github.com/civic-source/us-code-tracker/commit/a62334d5079ab24ac3961632f3adebad5ef1e178))
* QA fixes batch — copy cite, 404, Schema.org, keyboard nav, empty state ([#129](https://github.com/civic-source/us-code-tracker/issues/129)) ([7e2a834](https://github.com/civic-source/us-code-tracker/commit/7e2a8344991f6460e546f9a912379f3e8a9d42c4))
* subsection anchor links with :target highlighting ([#131](https://github.com/civic-source/us-code-tracker/issues/131)) ([#135](https://github.com/civic-source/us-code-tracker/issues/135)) ([3607e15](https://github.com/civic-source/us-code-tracker/commit/3607e15d463ea8812d9cbce8e7703c081cc36ad8))
* **transformer:** add 'status' frontmatter field for section state ([#90](https://github.com/civic-source/us-code-tracker/issues/90)) ([#91](https://github.com/civic-source/us-code-tracker/issues/91)) ([686e1de](https://github.com/civic-source/us-code-tracker/commit/686e1deaa3eb764a8a5fda5fdd25ea7a91662595))
* upgrade to Astro 6, Zod 4, @astrojs/svelte 8 ([#61](https://github.com/civic-source/us-code-tracker/issues/61), [#85](https://github.com/civic-source/us-code-tracker/issues/85)) ([#113](https://github.com/civic-source/us-code-tracker/issues/113)) ([3a1caa5](https://github.com/civic-source/us-code-tracker/commit/3a1caa515e8b96be44d87ef12c5f9b472dd9f043))
* Version timeline redesign + dependency fixes + import observability ([#62](https://github.com/civic-source/us-code-tracker/issues/62)) ([d6fff07](https://github.com/civic-source/us-code-tracker/commit/d6fff074ad2bb4350b92ccf60461ff480f4a275e))
* **web:** add auto-generated article table of contents ([#71](https://github.com/civic-source/us-code-tracker/issues/71)) ([#74](https://github.com/civic-source/us-code-tracker/issues/74)) ([06476b1](https://github.com/civic-source/us-code-tracker/commit/06476b1c0d2a2b53ac8c652ee31493bd9ea54079))
* **web:** add desktop focus mode for distraction-free reading ([#109](https://github.com/civic-source/us-code-tracker/issues/109)) ([#112](https://github.com/civic-source/us-code-tracker/issues/112)) ([8b86bab](https://github.com/civic-source/us-code-tracker/commit/8b86babc4394e2f7c96a2c259214998f6f873a03))
* **web:** add historical versions count and sync frequency to landing page ([#79](https://github.com/civic-source/us-code-tracker/issues/79)) ([#84](https://github.com/civic-source/us-code-tracker/issues/84)) ([a96ce75](https://github.com/civic-source/us-code-tracker/commit/a96ce75f6224c70ca303e94faf1d83748dcfabaa))
* **web:** add in-title section search filter to expandable TOC ([#92](https://github.com/civic-source/us-code-tracker/issues/92)) ([#94](https://github.com/civic-source/us-code-tracker/issues/94)) ([85da5fa](https://github.com/civic-source/us-code-tracker/commit/85da5fa7e35a313f2a0d96a195d62f238f5e4c26))
* **web:** add per-section change indicators to title TOC ([#95](https://github.com/civic-source/us-code-tracker/issues/95)) ([#97](https://github.com/civic-source/us-code-tracker/issues/97)) ([551d748](https://github.com/civic-source/us-code-tracker/commit/551d7484b275b31214fc88db9da4e921b983fd2c))
* **web:** add Recently Changed Sections to landing page ([#78](https://github.com/civic-source/us-code-tracker/issues/78)) ([#96](https://github.com/civic-source/us-code-tracker/issues/96)) ([561414f](https://github.com/civic-source/us-code-tracker/commit/561414f565449148e0a526eadb263f2a636ec1e8))
* **web:** add URL hash deep-linking for title TOC chapters ([#92](https://github.com/civic-source/us-code-tracker/issues/92)) ([#98](https://github.com/civic-source/us-code-tracker/issues/98)) ([6315b40](https://github.com/civic-source/us-code-tracker/commit/6315b40c4c2e8bc10a8a891be1211342f4a9bd2e))
* **web:** adopt Gov.uk design patterns — typography + print button ([#122](https://github.com/civic-source/us-code-tracker/issues/122)) ([ad946ee](https://github.com/civic-source/us-code-tracker/commit/ad946eefed7f0f2a2ac35d2a9cb9dda70a9d131d))
* **web:** auto-link cross-references in statute text ([#121](https://github.com/civic-source/us-code-tracker/issues/121)) ([#125](https://github.com/civic-source/us-code-tracker/issues/125)) ([e94d629](https://github.com/civic-source/us-code-tracker/commit/e94d629a6faf3e481fa23391437cd3ba515c01b0))
* **web:** chapter pages show full statute text inline ([#99](https://github.com/civic-source/us-code-tracker/issues/99)) ([#100](https://github.com/civic-source/us-code-tracker/issues/100)) ([9162c59](https://github.com/civic-source/us-code-tracker/commit/9162c59328eceac01d6bc4bfc0a134206d944298))
* **web:** desktop/mobile reading experience optimization ([#109](https://github.com/civic-source/us-code-tracker/issues/109)) ([#110](https://github.com/civic-source/us-code-tracker/issues/110)) ([29b2263](https://github.com/civic-source/us-code-tracker/commit/29b2263b9320905b981c396c6d9f2722ae950f3e))
* **web:** persistent 3-column layout at 2xl viewport ([#148](https://github.com/civic-source/us-code-tracker/issues/148)) ([#156](https://github.com/civic-source/us-code-tracker/issues/156)) ([bb7b0aa](https://github.com/civic-source/us-code-tracker/commit/bb7b0aa515863a5fc2d1ce19c9850b48785638cf))
* **web:** readability improvements — line-height tuning + reading time ([#119](https://github.com/civic-source/us-code-tracker/issues/119)) ([#120](https://github.com/civic-source/us-code-tracker/issues/120)) ([d174bdc](https://github.com/civic-source/us-code-tracker/commit/d174bdc0304c4943d8ea0f62e37a755748a14337))
* **web:** redesign title page as expandable full-title TOC ([#92](https://github.com/civic-source/us-code-tracker/issues/92)) ([#93](https://github.com/civic-source/us-code-tracker/issues/93)) ([f83b679](https://github.com/civic-source/us-code-tracker/commit/f83b6791d2d73fefc57853e5c5de24eddf2600c1))
* **web:** replace PrecedentDrawer with inline case law display ([#118](https://github.com/civic-source/us-code-tracker/issues/118)) ([5125d19](https://github.com/civic-source/us-code-tracker/commit/5125d195103ecf30726ce558e6fe32eccf7f332f))
* **web:** USWDS-inspired civic palette + nav titles + breadcrumb polish ([#128](https://github.com/civic-source/us-code-tracker/issues/128)) ([9fd167e](https://github.com/civic-source/us-code-tracker/commit/9fd167ee735ea03fc3816eeb9e65f08704b6b038))
* wire PrecedentDrawer to real case law data from CourtListener ([#43](https://github.com/civic-source/us-code-tracker/issues/43)) ([#116](https://github.com/civic-source/us-code-tracker/issues/116)) ([e270f21](https://github.com/civic-source/us-code-tracker/commit/e270f2169ee7444a4d55ee86dac2257c4b19b4fa))


### Bug Fixes

* **a11y:** add status icons and text labels for colorblind accessibility ([#70](https://github.com/civic-source/us-code-tracker/issues/70)) ([#75](https://github.com/civic-source/us-code-tracker/issues/75)) ([198fa84](https://github.com/civic-source/us-code-tracker/commit/198fa845fa4006c0bd928166ca461ed8a56e1122))
* **a11y:** address Lighthouse audit findings — contrast, touch targets, labels ([#123](https://github.com/civic-source/us-code-tracker/issues/123)) ([362874d](https://github.com/civic-source/us-code-tracker/commit/362874dc9cbf9facc85f9125f7a47c33aa4c71c8))
* **a11y:** fix dark mode contrast on chapter page sticky headers ([#141](https://github.com/civic-source/us-code-tracker/issues/141)) ([8ec9b28](https://github.com/civic-source/us-code-tracker/commit/8ec9b28b316c819217141017012453c3981d5fb4))
* **a11y:** improve chapter description text contrast to meet WCAG AA ([#136](https://github.com/civic-source/us-code-tracker/issues/136)) ([4f6a0d2](https://github.com/civic-source/us-code-tracker/commit/4f6a0d2ab023ee6ec8e96d3040af72b937f8a651))
* Accessibility, typography, and error logging improvements ([#73](https://github.com/civic-source/us-code-tracker/issues/73)) ([9bcb60f](https://github.com/civic-source/us-code-tracker/commit/9bcb60f74a19862fc358fb2c999fa181dcb0211b))
* add explicit read-all permissions to CI workflow (Scorecard finding) ([9ad9914](https://github.com/civic-source/us-code-tracker/commit/9ad9914206361f256fbeadc00432950613f1bcb6))
* address CodeQL real-bug findings (6 surgical changes) ([#170](https://github.com/civic-source/us-code-tracker/issues/170)) ([5395114](https://github.com/civic-source/us-code-tracker/commit/53951146493bca58a2364459129ed1d9304d67a7))
* **ci:** fetch PR base SHA before commitlint validation ([#86](https://github.com/civic-source/us-code-tracker/issues/86)) ([b9adc61](https://github.com/civic-source/us-code-tracker/commit/b9adc611e7fd118bbb4471c658d4b7f43343fda0))
* **ci:** make commitlint non-blocking with continue-on-error ([#140](https://github.com/civic-source/us-code-tracker/issues/140)) ([f076ff7](https://github.com/civic-source/us-code-tracker/commit/f076ff7c917835ee2226992f86feab84e300ead4))
* **ci:** tighten token permissions + add CodeQL SAST workflow ([#166](https://github.com/civic-source/us-code-tracker/issues/166)) ([be07a2e](https://github.com/civic-source/us-code-tracker/commit/be07a2ecb479a108183501680ed109de1b5292ff))
* **ci:** use --force on git fetch --tags in deploy workflow ([#104](https://github.com/civic-source/us-code-tracker/issues/104)) ([619459c](https://github.com/civic-source/us-code-tracker/commit/619459c7d3925b153b2765c62c2cbb1d91b2e720))
* **ci:** use submodule commit SHA for diff cache key ([#81](https://github.com/civic-source/us-code-tracker/issues/81)) ([eb90f92](https://github.com/civic-source/us-code-tracker/commit/eb90f92d9465c6579dee638a653da222b9c0e0da))
* **deps:** patch 7 open Dependabot security alerts ([#165](https://github.com/civic-source/us-code-tracker/issues/165)) ([692a0bc](https://github.com/civic-source/us-code-tracker/commit/692a0bce8a16eabed3320181385dec475348ac24))
* **mobile:** critical mobile fixes — overflow, indentation, sticky headers ([#142](https://github.com/civic-source/us-code-tracker/issues/142)) ([af5ef47](https://github.com/civic-source/us-code-tracker/commit/af5ef4719d12c3bd893f0817516ad1057d74f04f))
* **mobile:** heading sizes, TOC scroll, prev/next truncation ([#143](https://github.com/civic-source/us-code-tracker/issues/143)) ([39d4ee6](https://github.com/civic-source/us-code-tracker/commit/39d4ee6aa51c8f48eeae7249e16f5051829b2829))
* **mobile:** responsiveness for chapter pages and statutory text ([#138](https://github.com/civic-source/us-code-tracker/issues/138)) ([a6607b8](https://github.com/civic-source/us-code-tracker/commit/a6607b8b4605d3d9572bde21885073c33706eedf))
* pin Scorecard workflow actions to SHA (Scorecard finding) ([4da6669](https://github.com/civic-source/us-code-tracker/commit/4da666938e13d180bbe9f2dcd5ef1ffa4abce8c9))
* pin Tailwind CSS to 4.1.18 to fix ESM chunk resolution ([#153](https://github.com/civic-source/us-code-tracker/issues/153)) ([#155](https://github.com/civic-source/us-code-tracker/issues/155)) ([4fff6e8](https://github.com/civic-source/us-code-tracker/commit/4fff6e83e27c56c4231c49e8528528e864db2c94))
* **scorecard:** pin codeql-action/upload-sarif to commit SHA ([#164](https://github.com/civic-source/us-code-tracker/issues/164)) ([21d22d0](https://github.com/civic-source/us-code-tracker/commit/21d22d06820bd0e748e50b99bd5f7a0ee5f0baa4))
* Security hardening + OG meta tags + CSP ([#67](https://github.com/civic-source/us-code-tracker/issues/67)) ([a30f0d7](https://github.com/civic-source/us-code-tracker/commit/a30f0d77234a8fe8067d3223bb45c03df4abb63f))
* **test:** add status field to generateFrontmatter test fixture ([#101](https://github.com/civic-source/us-code-tracker/issues/101)) ([9a8a781](https://github.com/civic-source/us-code-tracker/commit/9a8a781d9190f52464735e5f72ef1b3218d8be53))
* update Scorecard actions to latest SHA (checkout v6.0.2, scorecard v2.4.3, upload-artifact v7) ([137f8d8](https://github.com/civic-source/us-code-tracker/commit/137f8d89ac05391a9a0c070103f495a176c84b16))
* **web:** add chapter topic hints and section title tooltips ([#102](https://github.com/civic-source/us-code-tracker/issues/102)) ([#103](https://github.com/civic-source/us-code-tracker/issues/103)) ([effa60e](https://github.com/civic-source/us-code-tracker/commit/effa60efff3b69f467056ead1549409a891263ea))
* **web:** add diff generation to deploy workflow + fix base URL in DiffViewer ([b73a69d](https://github.com/civic-source/us-code-tracker/commit/b73a69db78547d98b925cd390b044996653c09ab))
* **web:** add floating Exit Focus button visible in focus mode ([#114](https://github.com/civic-source/us-code-tracker/issues/114)) ([e834073](https://github.com/civic-source/us-code-tracker/commit/e834073c22f54830add35aca34d7cdc936bd39d2))
* **web:** add Renumbered badge to browse listings, cap Change History at 10 ([#89](https://github.com/civic-source/us-code-tracker/issues/89)) ([0f59aae](https://github.com/civic-source/us-code-tracker/commit/0f59aaef752ffd7354bcbce2115e72bff55c75d7)), closes [#88](https://github.com/civic-source/us-code-tracker/issues/88)
* **web:** hide duplicate h1 heading in chapter inline content ([#105](https://github.com/civic-source/us-code-tracker/issues/105)) ([dce2445](https://github.com/civic-source/us-code-tracker/commit/dce24457f515fda6b7d268acd51797747eb3b83c))
* **web:** move all template computation to frontmatter to fix esbuild ([#106](https://github.com/civic-source/us-code-tracker/issues/106)) ([828df70](https://github.com/civic-source/us-code-tracker/commit/828df706eda05a21273ad7e668cf00a708aba2db))
* **web:** multipage design review — 4 fixes from consensus vote ([#111](https://github.com/civic-source/us-code-tracker/issues/111)) ([404f7ae](https://github.com/civic-source/us-code-tracker/commit/404f7aeba308da064fe867afca8b7c489dc11eb4))
* **web:** replace regex HTML sanitization with sanitize-html ([#171](https://github.com/civic-source/us-code-tracker/issues/171)) ([23297e9](https://github.com/civic-source/us-code-tracker/commit/23297e9446d04adf0b7c3da913fb8f0562759c37))
* **web:** resolve 404s on Recently Changed Sections links ([#108](https://github.com/civic-source/us-code-tracker/issues/108)) ([ba8451e](https://github.com/civic-source/us-code-tracker/commit/ba8451ea123dbc34cf91d8f7e5488b4195502073))

## [0.8.0](https://github.com/civic-source/us-code-tracker/compare/v0.7.0...v0.8.0) (2026-12-24)


### Features

* add bounded streaming source census ([#636](https://github.com/civic-source/us-code-tracker/issues/636)) ([a6b5071](https://github.com/civic-source/us-code-tracker/commit/a6b5071064ef69b5b893cdea3d2817a72978b23c))
* add bounded unknown-status source diagnostics ([#638](https://github.com/civic-source/us-code-tracker/issues/638)) ([73c30d5](https://github.com/civic-source/us-code-tracker/commit/73c30d55c1596f2abec4b600678da2051d886b11))
* add digest-aware release coverage reducer ([#635](https://github.com/civic-source/us-code-tracker/issues/635)) ([5f461f4](https://github.com/civic-source/us-code-tracker/commit/5f461f44c3dd56a4a45aeb2ec3715ac44c31c3f6))
* add explicit renumbered census status policy ([#637](https://github.com/civic-source/us-code-tracker/issues/637)) ([3d0aca1](https://github.com/civic-source/us-code-tracker/commit/3d0aca1ef2ed5d06dd9325459b2870c8a1715a55))
* add independent regular-title census verification ([#634](https://github.com/civic-source/us-code-tracker/issues/634)) ([5ab5530](https://github.com/civic-source/us-code-tracker/commit/5ab5530c9aaa9edd7f3899e484f6c862329a3040))
* add opt-in native Notes verification ([b600222](https://github.com/civic-source/us-code-tracker/commit/b600222f33030ac8f88149f12d9beb5cde033f9d))
* add opt-in streamed owner census checks ([#633](https://github.com/civic-source/us-code-tracker/issues/633)) ([5c66a11](https://github.com/civic-source/us-code-tracker/commit/5c66a116afe3e1df755715744b24847486e20b3c))
* add recoverable source census generation primitives ([#639](https://github.com/civic-source/us-code-tracker/issues/639)) ([8bcb8ad](https://github.com/civic-source/us-code-tracker/commit/8bcb8adc3793e06942c1e0133faf136449a556e0))
* admit a private chapterless statute placement ([#487](https://github.com/civic-source/us-code-tracker/issues/487)) ([d6c579d](https://github.com/civic-source/us-code-tracker/commit/d6c579d558fd8464374b8e784d9677f5b4f607f9))
* admit private lettered Title 27 capsules ([#489](https://github.com/civic-source/us-code-tracker/issues/489)) ([8c96e28](https://github.com/civic-source/us-code-tracker/commit/8c96e2885cb0120f2f294c027d8fc9d65c7d0f22))
* **audit:** add bounded compact evidence and native table grid primitives ([#701](https://github.com/civic-source/us-code-tracker/issues/701)) ([41be6ea](https://github.com/civic-source/us-code-tracker/commit/41be6eafe4825999e12b54db28e8de67a4b5593c))
* **audit:** add bounded native source evidence foundations ([#704](https://github.com/civic-source/us-code-tracker/issues/704)) ([b390c9f](https://github.com/civic-source/us-code-tracker/commit/b390c9f5446be35b8ea55ba5af3fd585188cd493))
* **audit:** add invented-only compact private report probe ([#706](https://github.com/civic-source/us-code-tracker/issues/706)) ([7040a80](https://github.com/civic-source/us-code-tracker/commit/7040a801b72daf9e55aed08cee813b65cdc235d2))
* **audit:** add opt-in streaming and sharded large-title verification ([#699](https://github.com/civic-source/us-code-tracker/issues/699)) ([6d899c9](https://github.com/civic-source/us-code-tracker/commit/6d899c9dbad61f30988686f9defa3ff1c2efbef3))
* **audit:** batch immutable Git reads and recognize exact two-column layout ([#698](https://github.com/civic-source/us-code-tracker/issues/698)) ([0db3252](https://github.com/civic-source/us-code-tracker/commit/0db32522c7c8903effe92691103c43bc48f11d50))
* **audit:** extend native subdivision and composed Notes validation ([#696](https://github.com/civic-source/us-code-tracker/issues/696)) ([5653334](https://github.com/civic-source/us-code-tracker/commit/5653334eeea078b45b251b7782d4980215a0987c))
* **audit:** extend private source evidence checks ([#708](https://github.com/civic-source/us-code-tracker/issues/708)) ([0fdb832](https://github.com/civic-source/us-code-tracker/commit/0fdb832d22fc0e27388e309fc6ef4511fa200a2a))
* **audit:** opt in to literal ordinary candidate rendering ([#697](https://github.com/civic-source/us-code-tracker/issues/697)) ([29c8475](https://github.com/civic-source/us-code-tracker/commit/29c847595a7b8f6b6bfa3745127dae3a6facccf6))
* **audit:** verify current aggregate member in source audit ([#687](https://github.com/civic-source/us-code-tracker/issues/687)) ([e1c28af](https://github.com/civic-source/us-code-tracker/commit/e1c28af248d1f04c521366513a372d43e1c9bdd0))
* bind held source checkpoint measurement evidence ([#640](https://github.com/civic-source/us-code-tracker/issues/640)) ([dc860b1](https://github.com/civic-source/us-code-tracker/commit/dc860b179fa4801e34d297622189162dfd4f31c3))
* capture a candidate owner frame from the verified OLRC member ([#609](https://github.com/civic-source/us-code-tracker/issues/609)) ([6f5b355](https://github.com/civic-source/us-code-tracker/commit/6f5b355efd4cb3feebbf777904e5d7efe04c421f))
* compare paired Title 18A candidate owner records ([#560](https://github.com/civic-source/us-code-tracker/issues/560)) ([12fd495](https://github.com/civic-source/us-code-tracker/commit/12fd49540e59d05d856dc521c94b4ebd2ee56b4e))
* compose verified native legal and single-dated Credit lanes ([#538](https://github.com/civic-source/us-code-tracker/issues/538)) ([e146fa0](https://github.com/civic-source/us-code-tracker/commit/e146fa0cf99235ae1e6138d8d01d58e6fa2a51d1))
* compose verified OLRC custody and candidate intake ([#589](https://github.com/civic-source/us-code-tracker/issues/589)) ([30a892e](https://github.com/civic-source/us-code-tracker/commit/30a892ef8332529a40e24ea96d7eed78255557e1))
* connect a complete Notes roster to the private chapter reader ([#531](https://github.com/civic-source/us-code-tracker/issues/531)) ([4c45822](https://github.com/civic-source/us-code-tracker/commit/4c45822678c3f9690290db7a4e3fe7bdd05c7f54))
* **data:** add reproducible eCFR bulk ingestion and recovery ([#354](https://github.com/civic-source/us-code-tracker/issues/354)) ([fce1bec](https://github.com/civic-source/us-code-tracker/commit/fce1bec5c376a32b6bb638bf1b63bba4a31d6801))
* **data:** add title-parameterized enrichment coverage and resumable batch runner ([#344](https://github.com/civic-source/us-code-tracker/issues/344)) ([d093409](https://github.com/civic-source/us-code-tracker/commit/d093409120bed7b9b6606f35f82a20494c43bde1))
* **data:** stage reproducible source corrections ([#375](https://github.com/civic-source/us-code-tracker/issues/375)) ([babbbe6](https://github.com/civic-source/us-code-tracker/commit/babbbe67e29342bf1468142270328fd1b77847bf))
* expose opt-in pinned archive selection to candidate callers ([#587](https://github.com/civic-source/us-code-tracker/issues/587)) ([3db36ff](https://github.com/civic-source/us-code-tracker/commit/3db36ffc0be3f841d7bb289ab3fd60949fac6ade))
* **fetcher:** expose finite exact-listing diagnostics ([#660](https://github.com/civic-source/us-code-tracker/issues/660)) ([3f48474](https://github.com/civic-source/us-code-tracker/commit/3f48474206d3692efc8fcc3748b3658aad5fe2d5))
* **fetcher:** verify exact OLRC listings and requalify history ([#656](https://github.com/civic-source/us-code-tracker/issues/656)) ([647d913](https://github.com/civic-source/us-code-tracker/commit/647d913dffac1b1960f724252c24a4f930f79a71))
* **fidelity:** add bounded reproducible source audits ([#389](https://github.com/civic-source/us-code-tracker/issues/389)) ([f2e62a4](https://github.com/civic-source/us-code-tracker/commit/f2e62a4a4f10e005ee4c40f695cab3e7e8344827))
* **fidelity:** verify retained appendix placements without rereading XML ([#496](https://github.com/civic-source/us-code-tracker/issues/496)) ([9fa2c28](https://github.com/civic-source/us-code-tracker/commit/9fa2c289194be78994ff903fcfb8a7a102a8331f))
* **history:** retain verified OLRC pilot snapshots ([#376](https://github.com/civic-source/us-code-tracker/issues/376)) ([dcc725a](https://github.com/civic-source/us-code-tracker/commit/dcc725a1078c7aab701b013b84d9c92ffffff0f8))
* **ingest:** add atomic restored-member registry transactions ([#664](https://github.com/civic-source/us-code-tracker/issues/664)) ([21fbe1a](https://github.com/civic-source/us-code-tracker/commit/21fbe1a78484fdcab5bafc2e8678dc2399547b4b))
* **ingest:** add bounded large-title streaming acquisition profile ([#666](https://github.com/civic-source/us-code-tracker/issues/666)) ([bde00cc](https://github.com/civic-source/us-code-tracker/commit/bde00ccbebd8b0dc87ecf1edd9e836bddbc82c58))
* **ingest:** add bounded neutral source observations ([#647](https://github.com/civic-source/us-code-tracker/issues/647)) ([65b3060](https://github.com/civic-source/us-code-tracker/commit/65b3060f7f6a32a524495f914abfe6357aa0ad8a))
* **ingest:** add bounded private Notes batch adapter and scope ledger ([#671](https://github.com/civic-source/us-code-tracker/issues/671)) ([18ee82e](https://github.com/civic-source/us-code-tracker/commit/18ee82eddaf1e0f580b2398ba4b90b1f51360dbf))
* **ingest:** add bounded restored archive measurement adapter ([#663](https://github.com/civic-source/us-code-tracker/issues/663)) ([0b73c90](https://github.com/civic-source/us-code-tracker/commit/0b73c90578bc466f14cc0797e4c93e3b8690e468))
* **ingest:** add finite private derived driver and readiness hook ([#676](https://github.com/civic-source/us-code-tracker/issues/676)) ([7d01e60](https://github.com/civic-source/us-code-tracker/commit/7d01e604c4a15b308c711adcdb07a32cc18b0c5d))
* **ingest:** add opt-in generic neutral Notes AST and private DOM witness ([#669](https://github.com/civic-source/us-code-tracker/issues/669)) ([af5fe1f](https://github.com/civic-source/us-code-tracker/commit/af5fe1f4409075577b85cf807a51bc1efbfa648b))
* **ingest:** add private literal grouped-status notice witnesses ([#693](https://github.com/civic-source/us-code-tracker/issues/693)) ([592fab7](https://github.com/civic-source/us-code-tracker/commit/592fab75f853deeac612b1284a3120c6bd2dbf6e))
* **ingest:** add redacted selected-member transport diagnostics ([#603](https://github.com/civic-source/us-code-tracker/issues/603)) ([7fe951a](https://github.com/civic-source/us-code-tracker/commit/7fe951a04c8c5e5130344ec3621d7fd846c08c9e))
* **ingest:** add reusable private derived evidence collector ([#677](https://github.com/civic-source/us-code-tracker/issues/677)) ([b551616](https://github.com/civic-source/us-code-tracker/commit/b5516161153b9210e5f359e6190f99ed2f9fa246))
* **ingest:** batch private Notes witnesses and generic survey profiles ([#670](https://github.com/civic-source/us-code-tracker/issues/670)) ([a3d7c9e](https://github.com/civic-source/us-code-tracker/commit/a3d7c9eea839cd97d3703a127443a1184eab5a04))
* **ingest:** bind private archive partitions to pinned source placement ([#494](https://github.com/civic-source/us-code-tracker/issues/494)) ([b2c0ae5](https://github.com/civic-source/us-code-tracker/commit/b2c0ae5029a4acf51d72f9915d1f280ff11188a4))
* **ingest:** bind private Title 27 catalog source placement ([#505](https://github.com/civic-source/us-code-tracker/issues/505)) ([9c7cdee](https://github.com/civic-source/us-code-tracker/commit/9c7cdee86ff048323126a395b8bf7718c89df6e0))
* **ingest:** bind retained ordinary Notes to native coordinates ([#648](https://github.com/civic-source/us-code-tracker/issues/648)) ([fbf927a](https://github.com/civic-source/us-code-tracker/commit/fbf927a1743e254da7abded532aac41643a56bf8))
* **ingest:** check committed source release evidence without publishing ([#462](https://github.com/civic-source/us-code-tracker/issues/462)) ([dcc348e](https://github.com/civic-source/us-code-tracker/commit/dcc348eb26c27968a5b2dfd6657738df3849cf20))
* **ingest:** compose reviewed acquisition-only coverage metadata ([#667](https://github.com/civic-source/us-code-tracker/issues/667)) ([842ba49](https://github.com/civic-source/us-code-tracker/commit/842ba49564bf7363756f30971c95056b390f38c1))
* **ingest:** connect private retained Notes batch validation stages ([#672](https://github.com/civic-source/us-code-tracker/issues/672)) ([a36584c](https://github.com/civic-source/us-code-tracker/commit/a36584c855b5eafc7024073a102070f89f163e15))
* **ingest:** consolidate private audit fidelity and throughput improvements ([#694](https://github.com/civic-source/us-code-tracker/issues/694)) ([85d6125](https://github.com/civic-source/us-code-tracker/commit/85d6125020b32905befde773915fb53f3a276130))
* **ingest:** expose finite private derived join diagnostics ([#675](https://github.com/civic-source/us-code-tracker/issues/675)) ([e55fac0](https://github.com/civic-source/us-code-tracker/commit/e55fac0dff4184436c673a1642900dd51e4177f5))
* **ingest:** expose offline release coverage reports ([6a8a0e7](https://github.com/civic-source/us-code-tracker/commit/6a8a0e7d0b62afbea076e4bfbb1d6410576a4024))
* **ingest:** extend private styled Notes and native frame evidence ([#653](https://github.com/civic-source/us-code-tracker/issues/653)) ([b86b4de](https://github.com/civic-source/us-code-tracker/commit/b86b4dedf2858588efc5248834ae1c8f74294e7b))
* **ingest:** maintain reusable restored-member batch validation ([#665](https://github.com/civic-source/us-code-tracker/issues/665)) ([9f1de07](https://github.com/civic-source/us-code-tracker/commit/9f1de07d9a89a2d68fa6e23e1db1eabe99ce1e1b))
* **ingest:** materialize private owner shards without overwrite ([#617](https://github.com/civic-source/us-code-tracker/issues/617)) ([df5737e](https://github.com/civic-source/us-code-tracker/commit/df5737e949ba8da950a29c86bf59136250977b7e))
* **ingest:** observe two native cohorts within one held archive ([#605](https://github.com/civic-source/us-code-tracker/issues/605)) ([e844fd5](https://github.com/civic-source/us-code-tracker/commit/e844fd59d181af2863f9da994e2d27ef27a96c0e))
* **ingest:** plan bounded private owner shards ([#616](https://github.com/civic-source/us-code-tracker/issues/616)) ([280ecab](https://github.com/civic-source/us-code-tracker/commit/280ecab01a43a89804626c6fc88110b0ac5e21dd))
* **ingest:** plan private shards from a held XML member ([#618](https://github.com/civic-source/us-code-tracker/issues/618)) ([8b2642a](https://github.com/civic-source/us-code-tracker/commit/8b2642a255727f187ad98859d7369eb7f34a7353))
* **ingest:** preserve bounded Revised Statutes leads in source credits ([#601](https://github.com/civic-source/us-code-tracker/issues/601)) ([a173815](https://github.com/civic-source/us-code-tracker/commit/a173815462a67c9c5ccbbdc212d9e119fb59f8ca))
* **ingest:** preserve ordered editorial Notes paragraphs in candidate projection ([#600](https://github.com/civic-source/us-code-tracker/issues/600)) ([8dedd1a](https://github.com/civic-source/us-code-tracker/commit/8dedd1a9ff02ed9965c3a51a18dbcff5c54dfd3e))
* **ingest:** preview one scheduled member through the bounded archive holder ([#602](https://github.com/civic-source/us-code-tracker/issues/602)) ([61e3bd1](https://github.com/civic-source/us-code-tracker/commit/61e3bd15e2e79af852175b9b0b64c865e274f05b))
* **ingest:** recognize classless inline effective-date notes ([#668](https://github.com/civic-source/us-code-tracker/issues/668)) ([0771061](https://github.com/civic-source/us-code-tracker/commit/0771061bf247c05a2b9212a66949c550f50d7273))
* **ingest:** recognize styled effective dates in the private Notes oracle ([#652](https://github.com/civic-source/us-code-tracker/issues/652)) ([a282898](https://github.com/civic-source/us-code-tracker/commit/a282898abec7ba4bff4d2a2444b0c5337561813d))
* **ingest:** report deterministic next-stage qualification queue ([#686](https://github.com/civic-source/us-code-tracker/issues/686)) ([6d6e110](https://github.com/civic-source/us-code-tracker/commit/6d6e110ecdf1391e79e4e096a8eefaffe92e920b))
* **ingest:** report held owners in private release staging ([#615](https://github.com/civic-source/us-code-tracker/issues/615)) ([607ea8f](https://github.com/civic-source/us-code-tracker/commit/607ea8f66e3a477c74ac33d50237924be5807ac4))
* **ingest:** stage inventory-checked title candidates ([#451](https://github.com/civic-source/us-code-tracker/issues/451)) ([77b5ce4](https://github.com/civic-source/us-code-tracker/commit/77b5ce4ae03a584df51df2bcc6f39beea601bfab))
* **ingest:** stage private grouped repeal receipts atomically ([#493](https://github.com/civic-source/us-code-tracker/issues/493)) ([2a9413b](https://github.com/civic-source/us-code-tracker/commit/2a9413b56ee9056376d1b8ad09a5cdb080351f3f))
* **ingest:** verify pinned appendix notice and owner inventory ([#461](https://github.com/civic-source/us-code-tracker/issues/461)) ([ab66bce](https://github.com/civic-source/us-code-tracker/commit/ab66bceb7f12027cd3e4b841afba07c8ca155bea))
* integrate verified title staging safeguards ([#572](https://github.com/civic-source/us-code-tracker/issues/572)) ([4993704](https://github.com/civic-source/us-code-tracker/commit/4993704d48ef01ba2911a135384f0949e0bfe163))
* observe direct editorial roles on pinned title inputs ([#563](https://github.com/civic-source/us-code-tracker/issues/563)) ([f42e9ee](https://github.com/civic-source/us-code-tracker/commit/f42e9eeb535f6232783c0b6a0ff4675436f57ae9))
* prepare private numbered statute capsules ([#490](https://github.com/civic-source/us-code-tracker/issues/490)) ([74574ea](https://github.com/civic-source/us-code-tracker/commit/74574eae13ee8c822f7f3082bfa077df17f8097e))
* preserve independently bound dates in private chapter headings ([#532](https://github.com/civic-source/us-code-tracker/issues/532)) ([9fa6550](https://github.com/civic-source/us-code-tracker/commit/9fa655075fa509a48bcb9a106de5f0d8fff4aa05))
* preserve private candidate diagnostics ([25ac967](https://github.com/civic-source/us-code-tracker/commit/25ac96718a5d57520990b3a10e94d04f93611139))
* preserve source-bound inert appendix references ([#555](https://github.com/civic-source/us-code-tracker/issues/555)) ([6f2a6ea](https://github.com/civic-source/us-code-tracker/commit/6f2a6ead32dd03727ef6c9dc97495c19a4b7d4d5))
* **qualification:** accept bounded compact validation profiles ([#712](https://github.com/civic-source/us-code-tracker/issues/712)) ([5104e3f](https://github.com/civic-source/us-code-tracker/commit/5104e3faca80ed9fd7bab6f16dc4035670659a13))
* **qualification:** add resumable bounded member verification ([#685](https://github.com/civic-source/us-code-tracker/issues/685)) ([07a1f0d](https://github.com/civic-source/us-code-tracker/commit/07a1f0db97f1679f643fc7de548b2a26ce19cbd8))
* **qualification:** add reviewed replacement reservation and tranche controls ([#684](https://github.com/civic-source/us-code-tracker/issues/684)) ([ad75985](https://github.com/civic-source/us-code-tracker/commit/ad75985e6275e11a92c0435e0d6b68f893d4d6fc))
* **qualification:** bind compact validation to owned fixed runtime ([#713](https://github.com/civic-source/us-code-tracker/issues/713)) ([369330a](https://github.com/civic-source/us-code-tracker/commit/369330af03edb78a128e37c9d7143683f8e21a94))
* **qualification:** bind versioned reservation and owned capture teardown ([#711](https://github.com/civic-source/us-code-tracker/issues/711)) ([d92db87](https://github.com/civic-source/us-code-tracker/commit/d92db87abf2f67f7a6cdf822f9765ab179fc76d6))
* **qualification:** compose, classify and diagnose bounded validation tranches ([#682](https://github.com/civic-source/us-code-tracker/issues/682)) ([caafabd](https://github.com/civic-source/us-code-tracker/commit/caafabd6510b83f4de6041df59749065312d6927))
* **qualification:** prepare recovery and publisher applicability evidence ([#683](https://github.com/civic-source/us-code-tracker/issues/683)) ([a529f9e](https://github.com/civic-source/us-code-tracker/commit/a529f9ea7af35f83fd51976ec16fdc66816b5277))
* **qualification:** summarize exact member coverage and exceptions ([#680](https://github.com/civic-source/us-code-tracker/issues/680)) ([98302a0](https://github.com/civic-source/us-code-tracker/commit/98302a09ef19c98f40c230a63b6b5142b2ba6ab6))
* **qualification:** validate versioned private audit admission proposals ([#709](https://github.com/civic-source/us-code-tracker/issues/709)) ([3e2cf62](https://github.com/civic-source/us-code-tracker/commit/3e2cf62030090e5ff1fc9a520cfd58c8b11aadf6))
* **quality:** evaluate evidence-bound draft triage offline ([#419](https://github.com/civic-source/us-code-tracker/issues/419)) ([7b2f8ce](https://github.com/civic-source/us-code-tracker/commit/7b2f8ce7cad5ee8463de3626bd94effa27477b18))
* **quality:** replay bounded opinion citation occurrences ([#417](https://github.com/civic-source/us-code-tracker/issues/417)) ([6e498c4](https://github.com/civic-source/us-code-tracker/commit/6e498c42ffd6466e776cdab782df9783841ef86c))
* **quality:** replay bounded Title 18 evidence ([#414](https://github.com/civic-source/us-code-tracker/issues/414)) ([3e8b963](https://github.com/civic-source/us-code-tracker/commit/3e8b963352167c7cb369cf305afc5525222ca0b2))
* **quality:** replay Maryland collection coverage ([#415](https://github.com/civic-source/us-code-tracker/issues/415)) ([6355d5a](https://github.com/civic-source/us-code-tracker/commit/6355d5ab013870215905ce15bbbd3c93a3c6012e))
* **quality:** replay scoped eCFR authority evidence ([#416](https://github.com/civic-source/us-code-tracker/issues/416)) ([dad538c](https://github.com/civic-source/us-code-tracker/commit/dad538cb39592256f7fbf823a5ae2ccc1fb152e5))
* **reader:** add a private source-owned chapter scope ([#499](https://github.com/civic-source/us-code-tracker/issues/499)) ([4cef5c0](https://github.com/civic-source/us-code-tracker/commit/4cef5c0e5fc11875b91f2770941eb066fd6099b4))
* **reader:** add private source and browse layouts ([#479](https://github.com/civic-source/us-code-tracker/issues/479)) ([b84c2ef](https://github.com/civic-source/us-code-tracker/commit/b84c2efddcf823d3f15dbadba6b2b45676041189))
* **reader:** bind optional publisher-literal candidate profile ([#695](https://github.com/civic-source/us-code-tracker/issues/695)) ([fd0dd1e](https://github.com/civic-source/us-code-tracker/commit/fd0dd1edac5566bedd0c5bbe2cf136b8feb6238b))
* **reader:** bind private Notes wrappers to issued source roles ([#512](https://github.com/civic-source/us-code-tracker/issues/512)) ([2985364](https://github.com/civic-source/us-code-tracker/commit/2985364d20bea50218e3d4a779561cff8ff7f8c4))
* **reader:** isolate source-evidence footnote rendering ([#460](https://github.com/civic-source/us-code-tracker/issues/460)) ([ddd94e3](https://github.com/civic-source/us-code-tracker/commit/ddd94e31953e61fed36152a4a887160a3f30af07))
* **reader:** prepare private whole editorial owner capsules ([#492](https://github.com/civic-source/us-code-tracker/issues/492)) ([be183d5](https://github.com/civic-source/us-code-tracker/commit/be183d56939c6168866e35390ee7edfbe046f4ea))
* **reader:** preserve private statutory effective-date notes ([#514](https://github.com/civic-source/us-code-tracker/issues/514)) ([740ca67](https://github.com/civic-source/us-code-tracker/commit/740ca671dc2e0e16d110802ff3fcaa3879d20ff7))
* **reader:** reconcile scoped prepared-owner shards offline ([#504](https://github.com/civic-source/us-code-tracker/issues/504)) ([ad1e317](https://github.com/civic-source/us-code-tracker/commit/ad1e3176c353166ffb61f94e68f79d1b8e7324f2))
* **reader:** require mixed Notes authority in private chapter builds ([#519](https://github.com/civic-source/us-code-tracker/issues/519)) ([d14d066](https://github.com/civic-source/us-code-tracker/commit/d14d0665bb29ba144e7745a56cfecb93660125f9))
* **reader:** show retained source health and scoped coverage ([#418](https://github.com/civic-source/us-code-tracker/issues/418)) ([87044b4](https://github.com/civic-source/us-code-tracker/commit/87044b4b08b808b359a1d2737ac075d9f57d3189))
* **reader:** validate one private composite source-owner preview ([#516](https://github.com/civic-source/us-code-tracker/issues/516)) ([0e5b942](https://github.com/civic-source/us-code-tracker/commit/0e5b942d7b6a57550b4b59a3e2fc17a85e05eea6))
* **reader:** validate private title composition and native Notes ([#520](https://github.com/civic-source/us-code-tracker/issues/520)) ([f0e0d79](https://github.com/civic-source/us-code-tracker/commit/f0e0d796568c3cdaf77fe7963223d7ee00963d5e))
* **reader:** verify authored notes in private chapter indexes ([#500](https://github.com/civic-source/us-code-tracker/issues/500)) ([66fd8ff](https://github.com/civic-source/us-code-tracker/commit/66fd8ff8b601f0ff3e828cb8c7aaf9d1afb2f116))
* **reader:** verify mixed source notes in private candidate builds ([#518](https://github.com/civic-source/us-code-tracker/issues/518)) ([4e672a3](https://github.com/civic-source/us-code-tracker/commit/4e672a3754d9cb99199aee031e6f73355d26a996))
* **reader:** verify search roster from exact candidate archive ([#474](https://github.com/civic-source/us-code-tracker/issues/474)) ([8caff3f](https://github.com/civic-source/us-code-tracker/commit/8caff3fe5d6382d9ae3b826f929b2c51ac76e80a))
* **reader:** verify the private Title 27 catalog archive ([#480](https://github.com/civic-source/us-code-tracker/issues/480)) ([6dd366d](https://github.com/civic-source/us-code-tracker/commit/6dd366d5396925b6955d2491eccfad13536d0eef))
* **reader:** verify typed archive destinations ([#478](https://github.com/civic-source/us-code-tracker/issues/478)) ([3e06086](https://github.com/civic-source/us-code-tracker/commit/3e06086cf4c72a4dcfec40c492b6fa8ca28f9f45))
* reconcile a bounded OLRC candidate roster from the verified member stream ([#590](https://github.com/civic-source/us-code-tracker/issues/590)) ([4581fca](https://github.com/civic-source/us-code-tracker/commit/4581fcacdd28d205bc666e541e816279dd2faa4d))
* **release:** assess committed source coverage without publishing ([#624](https://github.com/civic-source/us-code-tracker/issues/624)) ([6466a83](https://github.com/civic-source/us-code-tracker/commit/6466a83ba516af724c77136b89f350c8b0bd887a))
* render private verified statute capsules ([#486](https://github.com/civic-source/us-code-tracker/issues/486)) ([304eaaf](https://github.com/civic-source/us-code-tracker/commit/304eaaf3f2fe755604406c80e4bd9d89eacaceb2))
* render verified private amendments notes ([#488](https://github.com/civic-source/us-code-tracker/issues/488)) ([77104c5](https://github.com/civic-source/us-code-tracker/commit/77104c57cc1cdd2f3d4ae3ada4b68ddbf273e1e0))
* replay independently reviewed owner frames offline ([#575](https://github.com/civic-source/us-code-tracker/issues/575)) ([b17d608](https://github.com/civic-source/us-code-tracker/commit/b17d6087e26677d135c15162913970f500526b39))
* **security,docs:** add transformer fuzzing, update SECURITY.md, and reconcile plan docs ([#335](https://github.com/civic-source/us-code-tracker/issues/335)) ([e4448a8](https://github.com/civic-source/us-code-tracker/commit/e4448a8be89753eb1f9a7152e349a2d24496ec53))
* **transformer:** add private native title Notes codecs ([#650](https://github.com/civic-source/us-code-tracker/issues/650)) ([5489527](https://github.com/civic-source/us-code-tracker/commit/54895272001d6d6f0053d083c49c450fd29aabf1))
* **transformer:** add private sparse title profile survey ([#651](https://github.com/civic-source/us-code-tracker/issues/651)) ([ea7235c](https://github.com/civic-source/us-code-tracker/commit/ea7235c59ab3ee98c66db73f33953d3c04a6b208))
* **transformer:** issue independently pinned complete Notes wrappers ([#498](https://github.com/civic-source/us-code-tracker/issues/498)) ([1679810](https://github.com/civic-source/us-code-tracker/commit/16798102ef33d5006eeb0af2aaa98b686dc31470))
* **transformer:** preserve inert references in inline source Notes quotes ([#515](https://github.com/civic-source/us-code-tracker/issues/515)) ([15f9e37](https://github.com/civic-source/us-code-tracker/commit/15f9e379bcf5cc4403ba50ba03dc2e0b6755425c))
* **transformer:** preserve native chapter legal-reader projections ([#524](https://github.com/civic-source/us-code-tracker/issues/524)) ([ac7195a](https://github.com/civic-source/us-code-tracker/commit/ac7195a9f0db59ff0effd83ad5c8552e14208779))
* **transformer:** preserve native editorial quote roles before Markdown ([#497](https://github.com/civic-source/us-code-tracker/issues/497)) ([4ce4119](https://github.com/civic-source/us-code-tracker/commit/4ce41197b0e443fb415cc957f88b21247845d3a8))
* **transformer:** preserve native ordered subsection forests ([#521](https://github.com/civic-source/us-code-tracker/issues/521)) ([d296d2d](https://github.com/civic-source/us-code-tracker/commit/d296d2d596473accb89bcc577f9638d507238c96))
* **transformer:** project source-bound candidate Notes ([#473](https://github.com/civic-source/us-code-tracker/issues/473)) ([0215541](https://github.com/civic-source/us-code-tracker/commit/02155411be5a2b1ebd651afb9491c2a04c6a3faa))
* **transformer:** qualify candidate mixed USLM prose slots ([#502](https://github.com/civic-source/us-code-tracker/issues/502)) ([59cdc65](https://github.com/civic-source/us-code-tracker/commit/59cdc65501fd20af2ac71548457127e6646fea99))
* **transformer:** replay one private owner from a large cohort ([#621](https://github.com/civic-source/us-code-tracker/issues/621)) ([ac9d0fc](https://github.com/civic-source/us-code-tracker/commit/ac9d0fce0889859dfd5c9c47adedb28bc3290f03))
* **transformer:** stage source-owned sections and grouped notices ([#450](https://github.com/civic-source/us-code-tracker/issues/450)) ([b4f16fa](https://github.com/civic-source/us-code-tracker/commit/b4f16fa825fa9e6a688d3f0c3bbf2a197474de3f))
* **transformer:** validate source-issued subchapter forest ancestry ([#506](https://github.com/civic-source/us-code-tracker/issues/506)) ([f209fce](https://github.com/civic-source/us-code-tracker/commit/f209fce9e534bfa27e53627bce7c50437a61deb8))
* **transformer:** verify a typed notice against its source receipt ([#476](https://github.com/civic-source/us-code-tracker/issues/476)) ([a7f6340](https://github.com/civic-source/us-code-tracker/commit/a7f6340cee65c82387511da8684d213ed3e0ed0a))
* validate repeated appendix Credit date pairs in candidate mode ([#554](https://github.com/civic-source/us-code-tracker/issues/554)) ([fa64548](https://github.com/civic-source/us-code-tracker/commit/fa645482ee40733e83ac8bbe781802aa3ca3fc9f))
* **validation:** verify scoped USLM source and page fidelity ([#372](https://github.com/civic-source/us-code-tracker/issues/372)) ([6917cda](https://github.com/civic-source/us-code-tracker/commit/6917cda62ec8cf41570d823474a594024bb18e7e))
* verify candidate appendix Notes from bounded source frames ([#557](https://github.com/civic-source/us-code-tracker/issues/557)) ([7b3ac7c](https://github.com/civic-source/us-code-tracker/commit/7b3ac7cf4c9cea83b2cf231e49006f113358647c))
* verify large pinned OLRC archive members without buffering ([#588](https://github.com/civic-source/us-code-tracker/issues/588)) ([6ad5489](https://github.com/civic-source/us-code-tracker/commit/6ad5489175871821483fe8718d49aedfb81ef778))
* verify one selected pinned member from an OLRC archive ([#586](https://github.com/civic-source/us-code-tracker/issues/586)) ([7867d2e](https://github.com/civic-source/us-code-tracker/commit/7867d2ee964237b2690dff4b56ce15ff767f834c))
* verify pinned owned-source batch receipts ([#485](https://github.com/civic-source/us-code-tracker/issues/485)) ([d0d690e](https://github.com/civic-source/us-code-tracker/commit/d0d690edc2aafe2923b8567c66558ca8d21235ab))
* verify private grouped repeal source receipts ([#491](https://github.com/civic-source/us-code-tracker/issues/491)) ([cf83719](https://github.com/civic-source/us-code-tracker/commit/cf837196beb7c7dc6a1d7f6d3fe2afb8e5bb4921))
* **web:** add safe responsive reading and exact citation navigation ([#373](https://github.com/civic-source/us-code-tracker/issues/373)) ([4c073aa](https://github.com/civic-source/us-code-tracker/commit/4c073aa6bf6349e1a75d530c00e4da4a13ab4269))
* **workbench:** wire opt-in local Gemma 4 evidence-bound draft adapter ([#346](https://github.com/civic-source/us-code-tracker/issues/346)) ([d6fbb0e](https://github.com/civic-source/us-code-tracker/commit/d6fbb0e850ffd28b26d3bd4c19e33998c836816d))


### Bug Fixes

* **a11y:** fix dark-mode pill contrast, caution token ratio, and invalid py-0.2 class ([#345](https://github.com/civic-source/us-code-tracker/issues/345)) ([91d06c7](https://github.com/civic-source/us-code-tracker/commit/91d06c7cf4b423c44f41a3d3f5cfe8fa7bc51d37))
* **audit:** independently qualify native editorial signature placement ([#690](https://github.com/civic-source/us-code-tracker/issues/690)) ([c76b47a](https://github.com/civic-source/us-code-tracker/commit/c76b47ab15e7858817a5628f079db4cb717bb02a))
* **audit:** preserve literal owner identity and isolate producer holds ([#689](https://github.com/civic-source/us-code-tracker/issues/689)) ([6cefdc9](https://github.com/civic-source/us-code-tracker/commit/6cefdc9ecdb08cb4170092327eb2147be45d72a1))
* **audit:** preserve source-owned Notes table lanes in private candidates ([#702](https://github.com/civic-source/us-code-tracker/issues/702)) ([e3c50f5](https://github.com/civic-source/us-code-tracker/commit/e3c50f53005dfe1cfe63b6479bf13935e5cf9ab0))
* **audit:** remediate AUD-001 through AUD-016 and complete canonical vertical slice ([#322](https://github.com/civic-source/us-code-tracker/issues/322)) ([2688b79](https://github.com/civic-source/us-code-tracker/commit/2688b79cf43e60c07d358cf8ba39340c4a493465))
* **build:** include derived public diffs in web build cache identity ([#423](https://github.com/civic-source/us-code-tracker/issues/423)) ([625f0ff](https://github.com/civic-source/us-code-tracker/commit/625f0fff0c4e7882ab489954c1558d64ebdf0ade))
* carry independent heading evidence through private HTML readback ([#535](https://github.com/civic-source/us-code-tracker/issues/535)) ([4accdd8](https://github.com/civic-source/us-code-tracker/commit/4accdd845872de301b16fe0b4b4e37f3a5cb1c2e))
* **ci:** overhaul sync-law.yml with typed CLI, scoped annotation, and PR promotion ([#336](https://github.com/civic-source/us-code-tracker/issues/336)) ([16dea7f](https://github.com/civic-source/us-code-tracker/commit/16dea7f303dba44b502ab867f58d5a8f5585142a))
* **deploy:** raise git maxBuffer in promote-publication for large import-state ([#323](https://github.com/civic-source/us-code-tracker/issues/323)) ([df4128e](https://github.com/civic-source/us-code-tracker/commit/df4128e9cb03a2f7c6e8b47a068e1ae8aab90b31))
* **deps:** patch sanitize-html and requalify historical reader ([#655](https://github.com/civic-source/us-code-tracker/issues/655)) ([f0786e7](https://github.com/civic-source/us-code-tracker/commit/f0786e72d27cf3139443f7f883f0e9c4c76a88a8))
* **diffs:** fail closed on Git errors and bind cached pairs to verified inputs ([#421](https://github.com/civic-source/us-code-tracker/issues/421)) ([9900aa6](https://github.com/civic-source/us-code-tracker/commit/9900aa63ff2bffe1e907d2a8c017cbc6a5960db8))
* exclude withdrawn statute pages from reader search ([#584](https://github.com/civic-source/us-code-tracker/issues/584)) ([f77d3de](https://github.com/civic-source/us-code-tracker/commit/f77d3de7a8b4737ccbd912ea4fe1e2ce318cc018))
* **fetcher:** distinguish native non-XML listing companions ([#659](https://github.com/civic-source/us-code-tracker/issues/659)) ([498a958](https://github.com/civic-source/us-code-tracker/commit/498a958bf591b6c75b3d9894fdfd21030cd738d6))
* **fetcher:** recognize exact changed-title listing markers ([#661](https://github.com/civic-source/us-code-tracker/issues/661)) ([bb421b2](https://github.com/civic-source/us-code-tracker/commit/bb421b24a5d2968a9de52a933454ebc3f970a908))
* **history:** withdraw unsupported published source claims ([#371](https://github.com/civic-source/us-code-tracker/issues/371)) ([80f8388](https://github.com/civic-source/us-code-tracker/commit/80f838890c2bee8c065a5e23b8ad711dcbb304d5))
* **ingest:** accept checkpoint edition in qualification queue ([#688](https://github.com/civic-source/us-code-tracker/issues/688)) ([7a347a5](https://github.com/civic-source/us-code-tracker/commit/7a347a59f96eb6fd311d8ed8f6d1b629f9811f30))
* **ingest:** preserve appendix stops during normalization ([#644](https://github.com/civic-source/us-code-tracker/issues/644)) ([5a48ea0](https://github.com/civic-source/us-code-tracker/commit/5a48ea038dc989b462fcbd4e4cf2fe939bf67f57))
* **ingest:** retain finite held frame-pins diagnostics ([#674](https://github.com/civic-source/us-code-tracker/issues/674)) ([e0ddf91](https://github.com/civic-source/us-code-tracker/commit/e0ddf915be3d7a7fc09f5fe310bb5baca34c8d21))
* **links:** update OLRC URLs, centralize URL builders, and add link validation ([#325](https://github.com/civic-source/us-code-tracker/issues/325)) ([aafe8d2](https://github.com/civic-source/us-code-tracker/commit/aafe8d29679a8b42482104c45a73c258bcb00418))
* preserve exact edition for private integer appendix routes ([#585](https://github.com/civic-source/us-code-tracker/issues/585)) ([1306f1c](https://github.com/civic-source/us-code-tracker/commit/1306f1ca3f7477fa627c0ade166a9bc6ff6e86ce))
* preserve exact excluded-law edition in private reader checks ([#577](https://github.com/civic-source/us-code-tracker/issues/577)) ([90f0658](https://github.com/civic-source/us-code-tracker/commit/90f0658eb8bdead4f458c4f23ab7b8e22e0a60df))
* preserve exactly one prefix on authenticated dated chapter labels ([#539](https://github.com/civic-source/us-code-tracker/issues/539)) ([4f4e612](https://github.com/civic-source/us-code-tracker/commit/4f4e6126a56471ff29526ab34122afc4fd88df86))
* preserve excluded-law appendix edition identity ([#573](https://github.com/civic-source/us-code-tracker/issues/573)) ([6157a72](https://github.com/civic-source/us-code-tracker/commit/6157a720af340a8484c501b763f1ec677d91ab24))
* **publication:** validate candidate annotations before updating the pin ([#447](https://github.com/civic-source/us-code-tracker/issues/447)) ([02297be](https://github.com/civic-source/us-code-tracker/commit/02297bea79c657f85057a577b294ab51eb532901))
* **qualification:** preserve exact LF-terminated terminal receipt pins ([#681](https://github.com/civic-source/us-code-tracker/issues/681)) ([8d5f603](https://github.com/civic-source/us-code-tracker/commit/8d5f6038c3422f358250e93c62348d6003d6b7da))
* **reader:** accept canonical exclusions in private browse editions ([#579](https://github.com/civic-source/us-code-tracker/issues/579)) ([6b7f567](https://github.com/civic-source/us-code-tracker/commit/6b7f567b934005687cf88bcc9cc35708cea8fd4f))
* **reader:** describe published coverage accurately ([#477](https://github.com/civic-source/us-code-tracker/issues/477)) ([674a9f8](https://github.com/civic-source/us-code-tracker/commit/674a9f8cba5f0803934e931a4aee7e210c561b90))
* **reader:** render verified ordinary Notes in the private chapter CLI ([#614](https://github.com/civic-source/us-code-tracker/issues/614)) ([bf9d6a7](https://github.com/civic-source/us-code-tracker/commit/bf9d6a79c1e6a1794d6f5979c5025ac29ab581aa))
* **reader:** repair source-credit links and style comparisons and footer ([#458](https://github.com/civic-source/us-code-tracker/issues/458)) ([6285664](https://github.com/civic-source/us-code-tracker/commit/6285664c8e1b9c3e4f8ceb49dd74632d2461e106))
* **reader:** replace example chapter labels with verified headings ([#456](https://github.com/civic-source/us-code-tracker/issues/456)) ([9648937](https://github.com/civic-source/us-code-tracker/commit/9648937393a8a8860ac4c696b7770325dffc51c0))
* **reader:** stage paired private builds from held source bytes ([#578](https://github.com/civic-source/us-code-tracker/issues/578)) ([9c5a979](https://github.com/civic-source/us-code-tracker/commit/9c5a979af874ac2242fe5c68c41f8992ea1d3644))
* **reader:** stage the shared private content serializer ([#511](https://github.com/civic-source/us-code-tracker/issues/511)) ([136271c](https://github.com/civic-source/us-code-tracker/commit/136271c07b350e3699914f5f324fbd1e431bc989))
* **reader:** use OLRC chapter headings across every regular title ([#457](https://github.com/civic-source/us-code-tracker/issues/457)) ([44aad29](https://github.com/civic-source/us-code-tracker/commit/44aad29700064c9160b814ad80c8ce9de8b9ae61))
* **reader:** verify complete private title Notes readback ([#646](https://github.com/civic-source/us-code-tracker/issues/646)) ([1e28b8c](https://github.com/civic-source/us-code-tracker/commit/1e28b8c1ab60a0b1326d0b1f07e1e28ee83964a9))
* recognize the attested Title 18A stylesheet token in diagnostics ([#562](https://github.com/civic-source/us-code-tracker/issues/562)) ([1c25cca](https://github.com/civic-source/us-code-tracker/commit/1c25ccab4541f94ea9c309e4b36782a066b016b6))
* refuse over-depth candidate reader content ([#608](https://github.com/civic-source/us-code-tracker/issues/608)) ([403515e](https://github.com/civic-source/us-code-tracker/commit/403515e0943e22945d5ae3d19e22c5881f11b8ba))
* **search:** ignore stale queries after scope changes ([#475](https://github.com/civic-source/us-code-tracker/issues/475)) ([22d8b0c](https://github.com/civic-source/us-code-tracker/commit/22d8b0c696f64e49f20b118ed52d710f48fc960a))
* **transformer:** preserve native dates and inert references ([#522](https://github.com/civic-source/us-code-tracker/issues/522)) ([1cbd6b6](https://github.com/civic-source/us-code-tracker/commit/1cbd6b677d79a34f34aa9e3768ea5c259e27b9fc))
* **transformer:** preserve native dates and small-caps headings ([#523](https://github.com/civic-source/us-code-tracker/issues/523)) ([85e1583](https://github.com/civic-source/us-code-tracker/commit/85e1583d518e1bd80a4d276bb0bc6a378013d4d5))
* **transformer:** preserve official text and editorial notes ([#370](https://github.com/civic-source/us-code-tracker/issues/370)) ([19ea87c](https://github.com/civic-source/us-code-tracker/commit/19ea87c46b056abd5de6a5b319a193d2a564154d))
* **transformer:** preserve source boundaries and reviewed history ([#388](https://github.com/civic-source/us-code-tracker/issues/388)) ([648dd32](https://github.com/civic-source/us-code-tracker/commit/648dd32c3a5875ba4c77c92f81d9863af1637213))
* **transformer:** preserve source-pinned operative paragraphs ([#517](https://github.com/civic-source/us-code-tracker/issues/517)) ([e92cc83](https://github.com/civic-source/us-code-tracker/commit/e92cc832a815fb981c9098bf8d5cb9981ebcaa7c))
* **transformer:** scope editorial signatures in candidate renders ([#470](https://github.com/civic-source/us-code-tracker/issues/470)) ([348ced1](https://github.com/civic-source/us-code-tracker/commit/348ced127dbfa498dd8e13c9858ac019962655fd))
* **transformer:** validate publisher edition exclusions ([#642](https://github.com/civic-source/us-code-tracker/issues/642)) ([f5edd44](https://github.com/civic-source/us-code-tracker/commit/f5edd44afd4a5225340716663115511a5403a55b))
* **verification:** preserve publisher exclusions in reader partition plans ([#643](https://github.com/civic-source/us-code-tracker/issues/643)) ([a81ac5e](https://github.com/civic-source/us-code-tracker/commit/a81ac5ea16c9e178092d2140d79fdd22be7eeb88))
* **verification:** reject search roots in paired private chapter output ([#542](https://github.com/civic-source/us-code-tracker/issues/542)) ([544c370](https://github.com/civic-source/us-code-tracker/commit/544c370005fb4b9b2c5d667a6057aeaca9d035c3))
* verify source Credit sequence and placement in paired HTML ([#537](https://github.com/civic-source/us-code-tracker/issues/537)) ([1603dc0](https://github.com/civic-source/us-code-tracker/commit/1603dc061eb9f7c31ac58b25c2d695bb78950713))
* **web:** distinguish data revisions from publisher editions ([#374](https://github.com/civic-source/us-code-tracker/issues/374)) ([3a6e5e3](https://github.com/civic-source/us-code-tracker/commit/3a6e5e3a1ab206c9cd37db053f92a4d792dfb40c))
* **web:** omit unsupported statute dates and legal force ([#441](https://github.com/civic-source/us-code-tracker/issues/441)) ([65836e9](https://github.com/civic-source/us-code-tracker/commit/65836e94251e09b46fb6e3253a1ef002826f3bc0))
* **web:** replace class:list with Svelte class expression in FederalRegisterActivity ([#341](https://github.com/civic-source/us-code-tracker/issues/341)) ([f0f8db6](https://github.com/civic-source/us-code-tracker/commit/f0f8db6a595d11209636b412212d2299545050e5))
* **web:** replace floating mobile inspector button with inline disclosure card ([#338](https://github.com/civic-source/us-code-tracker/issues/338)) ([216ec8a](https://github.com/civic-source/us-code-tracker/commit/216ec8aeeaa7621356b667c174eb075ef7196054))


### Performance Improvements

* **audit:** project literal source brackets for private candidate rendering ([#700](https://github.com/civic-source/us-code-tracker/issues/700)) ([515c755](https://github.com/civic-source/us-code-tracker/commit/515c75530c93728498b98ba2aef28d0f3668adfb))
* **fidelity:** index section lookups once per source title ([#495](https://github.com/civic-source/us-code-tracker/issues/495)) ([54eebac](https://github.com/civic-source/us-code-tracker/commit/54eebac44421493640579fbb5b1ea87aab4794a4))
* **history:** verify the registry once per admission operation ([#705](https://github.com/civic-source/us-code-tracker/issues/705)) ([0a0582d](https://github.com/civic-source/us-code-tracker/commit/0a0582d24aae6bad49c5249af907744662d03d64))
* **qualification:** reserve exact compact evidence pack size ([#710](https://github.com/civic-source/us-code-tracker/issues/710)) ([d4e0054](https://github.com/civic-source/us-code-tracker/commit/d4e005453d56ae0e70f01869d7f7371d4fca50d9))
* **reader:** keep Tracker compact and move comparison traffic to Compare ([#448](https://github.com/civic-source/us-code-tracker/issues/448)) ([aea8145](https://github.com/civic-source/us-code-tracker/commit/aea814594ffafc35a51eff7828a5a67895e54e00))
* **web:** shrink static HTML artifact below GitHub Pages 10GB limit ([#340](https://github.com/civic-source/us-code-tracker/issues/340)) ([86aaaa6](https://github.com/civic-source/us-code-tracker/commit/86aaaa665021963b645114165d6524e0f7ce5457))

## [0.7.0](https://github.com/civic-source/us-code-tracker/compare/v0.6.1...v0.7.0) (2026-11-22)


### Features

* **enrichment:** implement regulatory and legislative schemas and dynamic client islands ([#295](https://github.com/civic-source/us-code-tracker/issues/295)) ([da46ea5](https://github.com/civic-source/us-code-tracker/commit/da46ea5f19ddcafd9291a7a38f83ba6d22424891))
* **pipeline:** add eCFR Parallel Table of Authorities regulations extractor script ([#297](https://github.com/civic-source/us-code-tracker/issues/297)) ([2b32aac](https://github.com/civic-source/us-code-tracker/commit/2b32aacf2361ee3b8113b917e5e6ce31d546bfd2))
* **publication:** promote us-code pl-119-73 pin, shards, and resolve security alerts ([#319](https://github.com/civic-source/us-code-tracker/issues/319)) ([f729c96](https://github.com/civic-source/us-code-tracker/commit/f729c9629656c69fa486fa2e88090b21aefe58c1))
* **transformer:** preserve sourceCredit and legislative history provenance ([#282](https://github.com/civic-source/us-code-tracker/issues/282)) ([ce8dcaf](https://github.com/civic-source/us-code-tracker/commit/ce8dcaf83d82afdab96b1cae32bea0ba31559d05))
* **web:** adopt USWDS civic design system, word-level redline diffs, and bump LTS deps ([8693c97](https://github.com/civic-source/us-code-tracker/commit/8693c972afb11661f5abef0c5e02f6158e631d86))
* **web:** elevate legislative timeline and compare releases with opendesign ([#303](https://github.com/civic-source/us-code-tracker/issues/303)) ([822d2a5](https://github.com/civic-source/us-code-tracker/commit/822d2a5f904a874f107bcdf4c99f0e1fda4f5d51))
* **web:** integrate govinfo, cornell lii, and oklch terminal themes ([#300](https://github.com/civic-source/us-code-tracker/issues/300)) ([d5553d2](https://github.com/civic-source/us-code-tracker/commit/d5553d296c9216dc10102734b2288f8c88346175))
* **web:** introduce OpenDesign tokens and multi-tab statute inspector ([#294](https://github.com/civic-source/us-code-tracker/issues/294)) ([1fd3dba](https://github.com/civic-source/us-code-tracker/commit/1fd3dba4333da78d16653d41fbf37f6fd1361d0e))
* **web:** modernize desktop layout across wide resolutions with opendesign ([#301](https://github.com/civic-source/us-code-tracker/issues/301)) ([16868ad](https://github.com/civic-source/us-code-tracker/commit/16868ad7b6152459d7f06a1f2fe13e98399acfe6))
* **web:** modernize homepage and title directory with opendesign ([#299](https://github.com/civic-source/us-code-tracker/issues/299)) ([4e5542c](https://github.com/civic-source/us-code-tracker/commit/4e5542c0d02d8cb85bc104310bd084afe0113b00))
* **workbench:** harden submodule working-tree sync, historical search UI, and SQL adapter ([#316](https://github.com/civic-source/us-code-tracker/issues/316)) ([cf22b73](https://github.com/civic-source/us-code-tracker/commit/cf22b730886723312ecd958d48393be67b993f18))
* **workbench:** implement USCT-001..036 M0-M6 canonical workbench and repairs ([#315](https://github.com/civic-source/us-code-tracker/issues/315)) ([579c9ee](https://github.com/civic-source/us-code-tracker/commit/579c9ee3def10057543784b40015e46e8fdc707f))


### Bug Fixes

* **annotator:** cap the CourtListener response body before parsing ([#268](https://github.com/civic-source/us-code-tracker/issues/268)) ([8fc1cd8](https://github.com/civic-source/us-code-tracker/commit/8fc1cd8e213bf9f47c1fa63c49c4262b0a175b15))
* **annotator:** use shared fetchWithRetry in CourtListener client ([#275](https://github.com/civic-source/us-code-tracker/issues/275)) ([15f0536](https://github.com/civic-source/us-code-tracker/commit/15f0536ea8e50ac9510076731e394be51e399bd0))
* **web:** resolve 2xl layout, section sorting, security hardening, and bundle footprint ([#276](https://github.com/civic-source/us-code-tracker/issues/276)) ([96addf4](https://github.com/civic-source/us-code-tracker/commit/96addf482350f6d9785338a3570081bbc33f286e))


### Performance Improvements

* **ci:** scope build to library packages and cache turborepo ([#296](https://github.com/civic-source/us-code-tracker/issues/296)) ([945e30f](https://github.com/civic-source/us-code-tracker/commit/945e30f36c45cec366d5921c2fdd02dca2f38902))
* **web:** accelerate static build with pagefind body and index ([#298](https://github.com/civic-source/us-code-tracker/issues/298)) ([e7e1420](https://github.com/civic-source/us-code-tracker/commit/e7e1420aa396d6d33132521de651815c4090cca1))
* **web:** enable html minification and optimize pagefind indexing ([#302](https://github.com/civic-source/us-code-tracker/issues/302)) ([ddd0c51](https://github.com/civic-source/us-code-tracker/commit/ddd0c513db3cfae430704b5bac61c8350b61c082))
* **web:** replace quadratic LCS with Myers diff and fix deploy workflow ([#281](https://github.com/civic-source/us-code-tracker/issues/281)) ([b85c564](https://github.com/civic-source/us-code-tracker/commit/b85c5640573b8a3dd77f3478425be2453e245604))
* **web:** statically compile chapter full-text rollups during build ([#284](https://github.com/civic-source/us-code-tracker/issues/284)) ([f33a757](https://github.com/civic-source/us-code-tracker/commit/f33a757e0b070c0bfc2e006db00552d4192bc83f)), closes [#279](https://github.com/civic-source/us-code-tracker/issues/279)

## [0.6.1](https://github.com/civic-source/us-code-tracker/compare/v0.6.0...v0.6.1) (2026-06-30)


### Bug Fixes

* **annotator,types:** bound untrusted strings flowing into the YAML sidecar ([#232](https://github.com/civic-source/us-code-tracker/issues/232)) ([#243](https://github.com/civic-source/us-code-tracker/issues/243)) ([66b7e3b](https://github.com/civic-source/us-code-tracker/commit/66b7e3b13a268015ead01da577d24a723c93dbdb))
* **annotator:** correct rate-limiter to 5000/hr and drop redundant bucket ([#230](https://github.com/civic-source/us-code-tracker/issues/230)) ([#248](https://github.com/civic-source/us-code-tracker/issues/248)) ([8d21c41](https://github.com/civic-source/us-code-tracker/commit/8d21c412d4c53d8553a3715b22c698b84ff53226))
* **annotator:** escape all string fields in sidecar YAML serialization ([#224](https://github.com/civic-source/us-code-tracker/issues/224)) ([765340c](https://github.com/civic-source/us-code-tracker/commit/765340c4e1760c3ee159bc539455adf6477c30a1))
* **annotator:** pin sourceUrl to CourtListener origin ([#223](https://github.com/civic-source/us-code-tracker/issues/223), finding 1) ([#225](https://github.com/civic-source/us-code-tracker/issues/225)) ([1b99e32](https://github.com/civic-source/us-code-tracker/commit/1b99e32760cb399f1f5c5e414c573496a1161039))
* **annotator:** validate CourtListener result elements before use ([#237](https://github.com/civic-source/us-code-tracker/issues/237)) ([#244](https://github.com/civic-source/us-code-tracker/issues/244)) ([b9dbaa2](https://github.com/civic-source/us-code-tracker/commit/b9dbaa2558841d4f5b7b0a8b4fc3cbb9ca8976b7))
* **ci:** decode+unzip OLRC archive before transforming in sync ([#204](https://github.com/civic-source/us-code-tracker/issues/204)) ([e7712cd](https://github.com/civic-source/us-code-tracker/commit/e7712cdde5bced13e205c66b0d4d916be730b095)), closes [#199](https://github.com/civic-source/us-code-tracker/issues/199)
* **ci:** make @civic-source/* resolvable for sync-law.yml inline scripts ([#198](https://github.com/civic-source/us-code-tracker/issues/198)) ([c3e1938](https://github.com/civic-source/us-code-tracker/commit/c3e1938003ead365fc77043e31e5e765fc340027)), closes [#194](https://github.com/civic-source/us-code-tracker/issues/194)
* **ci:** pass OLRC-derived values via env to prevent shell injection in sync-law ([#229](https://github.com/civic-source/us-code-tracker/issues/229)) ([#240](https://github.com/civic-source/us-code-tracker/issues/240)) ([bfe2a25](https://github.com/civic-source/us-code-tracker/commit/bfe2a25090bafb0a50eb9a28f70e13c4969fa661))
* **fetcher:** decouple decompressed-size cap from download cap ([#226](https://github.com/civic-source/us-code-tracker/issues/226)) ([#227](https://github.com/civic-source/us-code-tracker/issues/227)) ([1d21fb3](https://github.com/civic-source/us-code-tracker/commit/1d21fb3385ee9304553b2fff5a0356ee16fc7fbc))
* **fetcher:** guard HashStore.load against non-object stores ([#238](https://github.com/civic-source/us-code-tracker/issues/238)) ([#247](https://github.com/civic-source/us-code-tracker/issues/247)) ([75c727d](https://github.com/civic-source/us-code-tracker/commit/75c727d2c6544b6ac78a10eb41be98c22a535093))
* **fetcher:** harden against SSRF and oversized downloads ([#205](https://github.com/civic-source/us-code-tracker/issues/205)) ([f4fbd50](https://github.com/civic-source/us-code-tracker/commit/f4fbd50018c97f3b0317ce988d124b3cdaf5975c)), closes [#201](https://github.com/civic-source/us-code-tracker/issues/201)
* **fetcher:** harden ZIP extraction, title padding, and HTML body cap ([#220](https://github.com/civic-source/us-code-tracker/issues/220)) ([cea57b7](https://github.com/civic-source/us-code-tracker/commit/cea57b724b348a11c99dfed0ba677de040bf3a68))
* **fetcher:** parse redesigned OLRC page (relative releasepoints hrefs) ([#217](https://github.com/civic-source/us-code-tracker/issues/217)) ([c0f523f](https://github.com/civic-source/us-code-tracker/commit/c0f523ff9f702f12479a81f49c787cadcfed9b04)), closes [#216](https://github.com/civic-source/us-code-tracker/issues/216)
* **fetcher:** stream-cap fetchXml body instead of buffering the whole ZIP ([#231](https://github.com/civic-source/us-code-tracker/issues/231)) ([#245](https://github.com/civic-source/us-code-tracker/issues/245)) ([c450e50](https://github.com/civic-source/us-code-tracker/commit/c450e5087be06fc7fbbafcf3cecf7e1a6c89fb9e))
* **scripts:** distinguish absent vs failed title fetches; gate resume cursor ([#236](https://github.com/civic-source/us-code-tracker/issues/236)) ([#246](https://github.com/civic-source/us-code-tracker/issues/246)) ([73c87c9](https://github.com/civic-source/us-code-tracker/commit/73c87c93a829d704cf0d97fbbc9a7f5be7d59133))
* **scripts:** drop shell from generate-diffs git calls + anchor tag validation ([#235](https://github.com/civic-source/us-code-tracker/issues/235)) ([#241](https://github.com/civic-source/us-code-tracker/issues/241)) ([6d30b77](https://github.com/civic-source/us-code-tracker/commit/6d30b7718d405cc317107b7d3960f678ce1473de))
* **shared:** harden fetchWithRetry (backoff cap, 429, Retry-After, aborts) ([#212](https://github.com/civic-source/us-code-tracker/issues/212)) ([6e632a1](https://github.com/civic-source/us-code-tracker/commit/6e632a1a87b9c8c6fc8ddf75d1fee324f792ab6c))
* **shared:** serialize TokenBucket.waitAndConsume to prevent over-issue ([#213](https://github.com/civic-source/us-code-tracker/issues/213)) ([7f92425](https://github.com/civic-source/us-code-tracker/commit/7f924251c8e999d56cc4d58e9c90bb9f0421af2e)), closes [#209](https://github.com/civic-source/us-code-tracker/issues/209)
* **transformer:** escape &lt; and &gt; in extracted text (XSS defense-in-depth) ([#207](https://github.com/civic-source/us-code-tracker/issues/207)) ([301e598](https://github.com/civic-source/us-code-tracker/commit/301e5983ca821fe5a5c0fa2c2ecc52983c5af5a6))
* **transformer:** escape YAML frontmatter strings (closes [#221](https://github.com/civic-source/us-code-tracker/issues/221)) ([#222](https://github.com/civic-source/us-code-tracker/issues/222)) ([e1f7d40](https://github.com/civic-source/us-code-tracker/commit/e1f7d402ab18ef32d810738370d16e2b224a0bdd))
* **types:** constrain rendered/fetched URLs to http(s) scheme ([#211](https://github.com/civic-source/us-code-tracker/issues/211)) ([63d4375](https://github.com/civic-source/us-code-tracker/commit/63d4375c7f6941650e28df615745b46330284a16)), closes [#210](https://github.com/civic-source/us-code-tracker/issues/210)
* uncited-case dedupe collapse and appendix-title path collision ([#206](https://github.com/civic-source/us-code-tracker/issues/206)) ([c7193dd](https://github.com/civic-source/us-code-tracker/commit/c7193dd14e82f21ea986f2ff5872956fcc009628)), closes [#202](https://github.com/civic-source/us-code-tracker/issues/202)
* **web:** escape JSON-LD to prevent &lt;/script&gt; breakout XSS ([#203](https://github.com/civic-source/us-code-tracker/issues/203)) ([0af8e74](https://github.com/civic-source/us-code-tracker/commit/0af8e74c7427ca48bbb694228478195950e0888c))
* **web:** sanitize rendered statute Markdown with rehype-sanitize ([#200](https://github.com/civic-source/us-code-tracker/issues/200)) ([#215](https://github.com/civic-source/us-code-tracker/issues/215)) ([2fb5ef8](https://github.com/civic-source/us-code-tracker/commit/2fb5ef8472f6eb1361a4429e1de346d040c492dc))

## [0.5.7](https://github.com/civic-source/us-code-tracker/compare/v0.5.6...v0.5.7) (2026-03-29)

### Features

* pre-computed static diffs for zero-API version comparison ([#55](https://github.com/civic-source/us-code-tracker/issues/55)) ([46b5dd1](https://github.com/civic-source/us-code-tracker/commit/46b5dd18f6a970be3aa0c780af8ba751d23f6452))

### Bug Fixes

* **scripts:** filter diffs to body-only changes, exclude frontmatter noise ([#55](https://github.com/civic-source/us-code-tracker/issues/55)) ([ea56f15](https://github.com/civic-source/us-code-tracker/commit/ea56f151ead06b62b61997dfb31b51e2f0a4d3a3))
* **web:** DiffViewer — eliminate N+1 API calls, clean markdown display ([577aed3](https://github.com/civic-source/us-code-tracker/commit/577aed3d40c4ab387e47fecd06312877a54684b7))
* **web:** resolve 5 DiffViewer cosmetic issues ([#50](https://github.com/civic-source/us-code-tracker/issues/50)-[#54](https://github.com/civic-source/us-code-tracker/issues/54)) ([35042bc](https://github.com/civic-source/us-code-tracker/commit/35042bcff02821c0f847d24464b4d757c0c368d2)), closes [#51](https://github.com/civic-source/us-code-tracker/issues/51) [#52](https://github.com/civic-source/us-code-tracker/issues/52) [#53](https://github.com/civic-source/us-code-tracker/issues/53)

## [0.5.6](https://github.com/civic-source/us-code-tracker/compare/v0.5.5...v0.5.6) (2026-03-29)

### Bug Fixes

* **scripts:** add network retry + error resilience to historical importer ([de6fec5](https://github.com/civic-source/us-code-tracker/commit/de6fec593af281a48a0f83d616bb57062c0b26ac))
* **scripts:** batch git add by title directory + use 255 verified release points ([7332794](https://github.com/civic-source/us-code-tracker/commit/73327942cf25a1fd24bf25bdc83333033f1c359a))

## [0.5.5](https://github.com/civic-source/us-code-tracker/compare/v0.5.4...v0.5.5) (2026-03-29)

### Features

* **web:** version timeline + comparison in DiffViewer ([#46](https://github.com/civic-source/us-code-tracker/issues/46)) ([20766db](https://github.com/civic-source/us-code-tracker/commit/20766db636068bb9324aff7d7a7b3c207ff64364))

## [0.5.4](https://github.com/civic-source/us-code-tracker/compare/v0.5.3...v0.5.4) (2026-03-29)

### Bug Fixes

* **scripts:** add cached release points fallback + graceful 302 handling ([0ac0041](https://github.com/civic-source/us-code-tracker/commit/0ac0041a8031ab6d22ef03dd1947a2dcfdd41d8f))

## [0.5.3](https://github.com/civic-source/us-code-tracker/compare/v0.5.2...v0.5.3) (2026-03-29)

### Bug Fixes

* **transformer:** reformat 47 sections with inline list markers ([#47](https://github.com/civic-source/us-code-tracker/issues/47)) ([335e0b7](https://github.com/civic-source/us-code-tracker/commit/335e0b78d21b5ae71330f3164716233abfba1129))

## [0.5.2](https://github.com/civic-source/us-code-tracker/compare/v0.5.1...v0.5.2) (2026-03-29)

### Features

* **web:** add notices for Omitted, Transferred, Renumbered sections ([#48](https://github.com/civic-source/us-code-tracker/issues/48)) ([32f416d](https://github.com/civic-source/us-code-tracker/commit/32f416d41e7553e000dc355ce6c6df173d5c43c7)), closes [#47](https://github.com/civic-source/us-code-tracker/issues/47)

## [0.5.1](https://github.com/civic-source/us-code-tracker/compare/v0.5.0...v0.5.1) (2026-03-29)

### Features

* **pipeline:** historical release point importer with delta detection ([#42](https://github.com/civic-source/us-code-tracker/issues/42)) ([8a689e4](https://github.com/civic-source/us-code-tracker/commit/8a689e41c5a8cc5b2f9a86f3ef81935d212d2067))
* **types:** add statute version reference fields to CaseAnnotation ([#43](https://github.com/civic-source/us-code-tracker/issues/43)) ([c315987](https://github.com/civic-source/us-code-tracker/commit/c315987afeb47cc7cc663b1dee72a8af043505db))

### Bug Fixes

* **scripts:** use relative imports for tsx compatibility ([9e0d79d](https://github.com/civic-source/us-code-tracker/commit/9e0d79d4fa92f8e53de5ab4c0d487d9f0598f4f2))

## [0.5.0](https://github.com/civic-source/us-code-tracker/compare/v0.4.6...v0.5.0) (2026-03-29)

### Features

* **annotator:** Precedent Mapping Phase A — schema, rate limiting, dedup ([#40](https://github.com/civic-source/us-code-tracker/issues/40)) ([36d4d97](https://github.com/civic-source/us-code-tracker/commit/36d4d972c903087a832eb007264c9c23b4d52267))

## [0.4.6](https://github.com/civic-source/us-code-tracker/compare/v0.4.5...v0.4.6) (2026-03-29)

### Bug Fixes

* **web:** improve Change History display and OLRC URL pattern ([#39](https://github.com/civic-source/us-code-tracker/issues/39)) ([8b24548](https://github.com/civic-source/us-code-tracker/commit/8b24548145b5c1a5c9eb6c11c2cbafb7b417e688))

## [0.4.5](https://github.com/civic-source/us-code-tracker/compare/v0.4.4...v0.4.5) (2026-03-29)

### Bug Fixes

* **web:** comprehensive design review — 9 issues fixed ([6465601](https://github.com/civic-source/us-code-tracker/commit/6465601bc1cd1132215df4fb6c30b8a11b25f335)), closes [#main-content](https://github.com/civic-source/us-code-tracker/issues/main-content)

## [0.4.4](https://github.com/civic-source/us-code-tracker/compare/v0.4.3...v0.4.4) (2026-03-29)

### Features

* **web:** prev/next navigation, back-to-top, responsive prose width ([94b7f91](https://github.com/civic-source/us-code-tracker/commit/94b7f917e281ccd93653d507dbef57ef82525732)), closes [#D4A843](https://github.com/civic-source/us-code-tracker/issues/D4A843)

### Bug Fixes

* **web:** search bar path, theme toggle, typography improvements ([3ce2cdf](https://github.com/civic-source/us-code-tracker/commit/3ce2cdf27603a21a4808ef746afa02bae316a4cc))

## [0.4.3](https://github.com/civic-source/us-code-tracker/compare/v0.4.2...v0.4.3) (2026-03-29)

### Features

* **web:** UI polish — homepage stats, favicon, browse bars, heading styling ([68ee2c3](https://github.com/civic-source/us-code-tracker/commit/68ee2c353c1f2226af973e9d1a4caa03e8e85c57))

## [0.4.2](https://github.com/civic-source/us-code-tracker/compare/v0.4.1...v0.4.2) (2026-03-29)

### Features

* **web:** improved list formatting, sidebar navigation, footer ([#37](https://github.com/civic-source/us-code-tracker/issues/37)) ([1a98216](https://github.com/civic-source/us-code-tracker/commit/1a9821694883b1f04660187622330ab3706b72a1))
* **web:** markdown rendering improvements — prose tuning, repealed notices, OLRC links ([#38](https://github.com/civic-source/us-code-tracker/issues/38)) ([0b4b1e5](https://github.com/civic-source/us-code-tracker/commit/0b4b1e50400ac8650918114965e13da2b525ed20))

## [0.4.1](https://github.com/civic-source/us-code-tracker/compare/v0.4.0...v0.4.1) (2026-03-29)

### Bug Fixes

* **web:** add trailing slash to base path — fixes broken navigation URLs ([8ce6250](https://github.com/civic-source/us-code-tracker/commit/8ce6250d9d418d76bccb583ab2e36a51d66c1fab))
* **web:** resolve 12 UX/UI audit findings — accessibility, navigation, design ([#37](https://github.com/civic-source/us-code-tracker/issues/37)) ([3a7e353](https://github.com/civic-source/us-code-tracker/commit/3a7e3531061610feeb810afa6dbaec66a0108936))

## [0.4.0](https://github.com/civic-source/us-code-tracker/compare/v0.3.0...v0.4.0) (2026-03-29)

### Features

* bulk import 9 titles (2,885 sections) + bulk-import script ([#34](https://github.com/civic-source/us-code-tracker/issues/34)) ([ecc5628](https://github.com/civic-source/us-code-tracker/commit/ecc5628220b364230654892d43e9af93f4cab610)), closes [#35](https://github.com/civic-source/us-code-tracker/issues/35)
* **web:** hierarchical navigation, Pagefind search, 46K page build ([#36](https://github.com/civic-source/us-code-tracker/issues/36)) ([b04e25c](https://github.com/civic-source/us-code-tracker/commit/b04e25c84c8510b9ee00a8e4fa0684f8d7c118fc))

### Bug Fixes

* **transformer:** handle deeply nested US Code titles ([#35](https://github.com/civic-source/us-code-tracker/issues/35)) ([abae5da](https://github.com/civic-source/us-code-tracker/commit/abae5da9059afc6ff6563c542582c319691b98f2))

## [0.3.0](https://github.com/civic-source/us-code-tracker/compare/v0.2.0...v0.3.0) (2026-03-29)

### Features

* **web:** wire Pagefind search and update content submodule ([2769c1f](https://github.com/civic-source/us-code-tracker/commit/2769c1f38a89cc77db7b0925c2efd8860e33a94a))

### Bug Fixes

* **ci:** add submodule checkout for Content Collections in CI/deploy ([f645f72](https://github.com/civic-source/us-code-tracker/commit/f645f729599993202d51fbabbe4384811ab92ac8))
* **ci:** correct deploy-pages and upload-pages-artifact SHA pins ([1f68c32](https://github.com/civic-source/us-code-tracker/commit/1f68c329e29d010ea410eca7c789834ca049a36a))

## [0.2.0](https://github.com/civic-source/us-code-tracker/compare/v0.1.0...v0.2.0) (2026-03-28)

### Features

* **web:** Content Collections, dynamic pages, Pagefind search ([#33](https://github.com/civic-source/us-code-tracker/issues/33), [#34](https://github.com/civic-source/us-code-tracker/issues/34)) ([ceaa785](https://github.com/civic-source/us-code-tracker/commit/ceaa785c1215d7a4d05a0ed1f5fb5dbf5f98758f))

### Bug Fixes

* **ci:** update action-gh-release to v2.6.1 for Node.js 24 ([#32](https://github.com/civic-source/us-code-tracker/issues/32)) ([40b2994](https://github.com/civic-source/us-code-tracker/commit/40b29943d837b010becb709cbb25b939da092562))

## [0.1.0](https://github.com/civic-source/us-code-tracker/compare/67d6f6907cc902d52bcb6a1089b09986e98fc9e3...v0.1.0) (2026-03-28)

### Features

* add observability package and Title 18 golden snapshot tests ([#11](https://github.com/civic-source/us-code-tracker/issues/11), [#3](https://github.com/civic-source/us-code-tracker/issues/3)) ([950ecf3](https://github.com/civic-source/us-code-tracker/commit/950ecf38500592eac4fe1a4cfa9dd540a1244d3b))
* add sync pipeline, deploy workflow, and mixed content tests ([#1](https://github.com/civic-source/us-code-tracker/issues/1), [#20](https://github.com/civic-source/us-code-tracker/issues/20)) ([cfadb7e](https://github.com/civic-source/us-code-tracker/commit/cfadb7ee7586de3b6a13e17ffb62fdfe5c64e15f)), closes [#21](https://github.com/civic-source/us-code-tracker/issues/21)
* align implementation to spec v1.1.0 ([#15](https://github.com/civic-source/us-code-tracker/issues/15), [#16](https://github.com/civic-source/us-code-tracker/issues/16), [#17](https://github.com/civic-source/us-code-tracker/issues/17)) ([3a343dc](https://github.com/civic-source/us-code-tracker/commit/3a343dc53e655b26221660793c29d1ba9c7b9582))
* **annotator:** implement CourtListener sidecar precedent annotator ([#15](https://github.com/civic-source/us-code-tracker/issues/15)) ([c12e37a](https://github.com/civic-source/us-code-tracker/commit/c12e37a3dcd1822a777f60c659a477c00e58d7e1))
* **fetcher:** implement OLRC fetcher with idempotency and retry ([#2](https://github.com/civic-source/us-code-tracker/issues/2)) ([e07442e](https://github.com/civic-source/us-code-tracker/commit/e07442ef33b7df0489dc62cce15359fa5456592d))
* **pipeline:** add orchestrator tests, E2E validation, and fetch CLI ([#6](https://github.com/civic-source/us-code-tracker/issues/6)) ([3b08b14](https://github.com/civic-source/us-code-tracker/commit/3b08b147a930ee8bf950c1bcdae01585cb068317))
* scaffold Turborepo monorepo with packages and CI ([#1](https://github.com/civic-source/us-code-tracker/issues/1)) ([67d6f69](https://github.com/civic-source/us-code-tracker/commit/67d6f6907cc902d52bcb6a1089b09986e98fc9e3))
* **transformer:** implement USLM XML → Markdown transformer ([#3](https://github.com/civic-source/us-code-tracker/issues/3)) ([5c3f9ff](https://github.com/civic-source/us-code-tracker/commit/5c3f9ff924d5d92d59e9d3452e1d6814349475b1))
* **web:** build Astro frontend with Tailwind v4, Svelte 5, Pagefind ([#4](https://github.com/civic-source/us-code-tracker/issues/4), [#16](https://github.com/civic-source/us-code-tracker/issues/16)) ([702f8fa](https://github.com/civic-source/us-code-tracker/commit/702f8fa237fea54c3cf43996bace279e44ecd5a1)), closes [#1B3A5C](https://github.com/civic-source/us-code-tracker/issues/1B3A5C) [#0D7377](https://github.com/civic-source/us-code-tracker/issues/0D7377) [#D4A843](https://github.com/civic-source/us-code-tracker/issues/D4A843)
* **web:** implement DiffViewer and PrecedentDrawer components ([#4](https://github.com/civic-source/us-code-tracker/issues/4)) ([0cbb4b1](https://github.com/civic-source/us-code-tracker/commit/0cbb4b1582500b5b9c9cc081f569b29e1d6e7b84))

### Bug Fixes

* **ci:** add @types/node to fetcher and transformer packages ([736347e](https://github.com/civic-source/us-code-tracker/commit/736347ef030378425c579bb587bc9bd537362767))
* **ci:** pin GitHub Actions to SHA + Node.js 24 + add test step ([#8](https://github.com/civic-source/us-code-tracker/issues/8)) ([5c67ffb](https://github.com/civic-source/us-code-tracker/commit/5c67ffb3658d22c6f537f8dd962dd8b46f3a8239))
* resolve critical QA findings — paths, security, timestamps ([#22](https://github.com/civic-source/us-code-tracker/issues/22)-[#25](https://github.com/civic-source/us-code-tracker/issues/25)) ([a78e9f1](https://github.com/civic-source/us-code-tracker/commit/a78e9f18fdfbc25d9d11938733a3b4685a813e02))
* **transformer:** migrate parser to preserveOrder for mixed content ([#21](https://github.com/civic-source/us-code-tracker/issues/21)) ([b2450ad](https://github.com/civic-source/us-code-tracker/commit/b2450ad97a3a768f2ff637844b1b0f58f15cb76c))
* **transformer:** support real OLRC USLM 1.0 data (uscDoc root) ([#31](https://github.com/civic-source/us-code-tracker/issues/31)) ([e2e3ffd](https://github.com/civic-source/us-code-tracker/commit/e2e3ffd5edbfe81176a5b17f2495cb869459b8af))
