# Проверка фактов (24.12.2026)

Проверяющий открывал первоисточники (curl / WebFetch / поиск). Порносайты не открывались, vidIQ не использовался.
Строк в таблице: 57; сначала важные для решений и помеченные opened=false.

## 0. Главное, что пропустили все шесть сборов: QUITTR закрылся

- Оба бывших сооснователя (Connor McLaren, Peter Adair) 20.11.2026 опубликовали «why we shut quittr down»: команда распалась; база была настроена неверно и оставила данные открытыми ([пост в X](https://x.com/connormclarenn/status/2123905160938496249), открыт через fxtwitter; [страница на сайте Moment](https://www.ownthemoment.app/why-quittr-shut-down), открыта).
- [Mashable](https://mashable.com/life/quittr-founders-back-with-moment-app) (открыт): те же двое запустили новое приложение Moment — без серий и без слова «зависимость», с кнопкой тяги и блокировщиком; по их сайту, первый год бесплатно для США (iOS).
- Карточки `id6532588521` нет ни в одном из 6 проверенных магазинов (US, GB, RU, CA, AU, DE: lookup пустой); Google Play `com.quittrapp.quittr_mobile_application_2` — 404. Приложение «QUITTR» в нынешнем App Store (0 оценок) — другой разработчик.
- Следствие: цены, воронка, рейтинг, «$500 тыс. в месяц» и «почти $3 млн за 2025» — это история, а не действующий конкурент.

## 1. Таблица

| Факт | Вердикт | Как правильно | Ссылка |
|---|---|---|---|
| QUITTR как действующий лидер (цены, 3 дня пробы, рейтинг 4.8, iOS en/es) | неверно (устарело) | Закрыт; из магазинов пропал к концу октября 2026 (дата — по блогам конкурентов), объявление 20.11.2026 | [X](https://x.com/connormclarenn/status/2123905160938496249), [Moment](https://www.ownthemoment.app/why-quittr-shut-down) |
| Утечка QUITTR: >600 тыс., ~100 тыс. несовершеннолетних, сообщено в сентябре 2025 | верно (дополнить) | Предупреждали минимум трое, первая — 03.07.2025; исправили лишь через недели после запросов 404 Media. Число 600 тыс. — оценка исследователя | [Techlicious](https://www.techlicious.com/blog/quittr-porn-addiction-app-leaked-what-users-say-they-watch/), [404 Media](https://www.404media.co/multiple-hackers-warned-anti-porn-app-quittr-about-security-issue-for-months/) |
| 404 Media: «сотни тысяч», компания говорила неправду, $500 тыс./мес | верно | $500 тыс. — в подзаголовке 404, независимо не подтверждено (adapty за 09.2026 даёт ~$20 тыс. и <$1 тыс.) | [404 Media](https://www.404media.co/viral-quittr-porn-addiction-app-exposed-the-masturbation-habits-of-hundreds-of-thousands-of-users/) |
| Цены QUITTR по adapty; «убран из App Store» | верно (цены исторические) | Снятие из стора подтверждается (см. §0) | [adapty](https://adapty.io/paywall-library/quittr/) |
| QUITTR $6,99/нед, $29,99/год без пробы (конец 2024) | верно (история) | | [Starter Story](https://www.starterstory.com/quittr-breakdown) |
| Воронка QUITTR: 10 вопросов, балл, подпись, скидка 80 % с таймером 5 мин, ~40 шагов | верно (история) | | [screensdesign](https://screensdesign.com/showcase/quittr-quit-porn-now) |
| $3 000 на старте, ~$1 000/мес креатору за 4 ролика | верно (со слов основателя) | | [Starter Story](https://www.starterstory.com/businesses/quittr/growth-channels) |
| The Week: 1 млн+ загрузок, ~100 тыс. платящих, ~$3 млн за 2025 | верно (со слов компании) | Это ожидание на 2025; компания закрыта | [The Week](https://theweek.com/health/the-app-tackling-porn-addiction) |
| Relay: 38 шагов, 7 дней → $149/год | верно по разбору | Дата разбора неизвестна; на сайте компании цена не проверена (страница 404) | [screensdesign](https://screensdesign.com/showcase/relay-quit-lust-addiction) |
| Brainbuddy: английский, цены $2,99–99,99, отзыв про обнуление | верно | | [App Store](https://apps.apple.com/us/app/brainbuddy-quit-porn-now/id726780077) |
| Fortify: $12 / $89,99 / $199,99, английский | верно | | [App Store](https://apps.apple.com/us/app/fortify-quit-porn-for-good/id1304648824) |
| Reboot: русский интерфейс, «от $15,99/мес», 4.8 (892) | неточно (цена) | Русский и 4.8 (892, US) верны; $15,99 — пакет на 1 месяц, 2 мес $26,99, 3 мес $32,99; в списке есть и «All Access» от $10,99 без срока. В российском сторе всего 12 оценок | [App Store](https://apps.apple.com/us/app/reboot-quit-porn/id1527555915?l=ru) |
| Step by Step: от 30 дней, бесплатный тест, цена только в боте, «100 000+» | верно («100 000+» — со слов компании) | | [stepbystep.bot](https://stepbystep.bot/) |
| stosn24: курс 3 900 ₽, консультация 12 500 ₽, 5 сессий 55 000 ₽ | верно | | [stosn24](https://stosn24.ru/products) |
| sa12.org: живые группы, Zoom и Telegram, 18+ | верно | | [sa12](https://sa12.org/) |
| BlockP: $9,99 / $29,99 / $49,99 / $34,99 / $69,99; обход через Screen Time | верно | | [App Store](https://apps.apple.com/us/app/blockp-%D0%B1%D0%BB%D0%BE%D0%BA%D0%B8%D1%80%D0%BE%D0%B2%D1%89%D0%B8%D0%BA-%D0%BF%D0%BE%D1%80%D0%BD%D0%BE/id6705133649?l=ru) |
| RevenueCat H&F: 6,9 % / 37,7 % / 2,9 % / 82,1 %; $4,99 / $9,99 / $39,94; $24,23 / $35,64 | верно | | [RevenueCat](https://www.revenuecat.com/state-of-subscription-apps-2026/) |
| Жёсткий пейвол 10,7 % против 2,1 % | неточно (без оговорки) | Цифры верны, но там же: через год удержание у обеих моделей почти одинаковое; сравнение разных приложений, не эксперимент; все категории | там же |
| ИИ против не-ИИ: 6,1/9,5 %, 21,1/30,7 %, возвраты 4,2/3,5 % | верно по удержанию; возвраты не перепроверены отдельно | | там же |
| Adapty H&F: 9,5 % → 42,2 % → 67,7 % (недельный с пробой); $70 против $17 (H&F) | верно | $70/$17 — именно Health & Fitness, не «все категории» | [Adapty](https://adapty.io/blog/health-fitness-app-subscription-benchmarks/) |
| Дорогие/дешёвые: удержание за год 23 % / 36 % | верно | | [RevenueCat](https://www.revenuecat.com/sosa-26-insights) |
| Партнёрские доли 20–30 %, $5–25 | верно (продавец софта) | | [WinWinKit](https://winwinkit.com/blog/creator-partnerships-mobile-app-affiliate-program-2026/) |
| CARES: 11 %, +3 п.п., 3,4–5,7 п.п. | верно | | [PDF](https://poverty-action.org/sites/default/files/publications/put_your_money_where_your_butt_is.pdf) |
| Halpern: залог 13,7 %, бросили 10,2 против 15,7 %, +13,2 п.п. | неточно | Цифры верны, но «залоговая» группа — это залог $150 **плюс $650 награды**, не чистый залог; 13,2 п.п. — расчётная оценка (инструментальные переменные, ДИ 3,1–22,8) | [Europe PMC](https://europepmc.org/article/PMC/PMC4471993) |
| Холодная почта 0,45 % (Belkins), 3,43 % (Instantly) | верно | | [Belkins](https://belkins.io/blog/cold-email-response-rates), [Instantly](https://instantly.ai/report-page) |
| МКБ-11 6C72: критерии, 6 мес, моральный дистресс | верно | | [Frontiers](https://www.frontiersin.org/journals/psychiatry/articles/10.3389/fpsyt.2025.1621136/full) |
| CSBD — расстройство контроля импульсов, не зависимость (opened=false) | верно | | [Reed 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9077619/) |
| Grubbs/Perry: моральная несовместимость | верно | | [PubMed](https://pubmed.ncbi.nlm.nih.gov/30076491/) |
| 42 страны: 4,84 / 8,17 / 2,42 %; 13,7 % обращались | верно | | [PMC10316175](https://pmc.ncbi.nlm.nih.gov/articles/PMC10316175/) |
| Метаанализ психотерапии 20 работ, 2 021 чел. | верно | SMD 1,05/1,07 — всего 3 и 2 межгрупповых сравнения | [PMC12231474](https://pmc.ncbi.nlm.nih.gov/articles/PMC12231474/) |
| Hands-off: 264 чел., d=1,32, тяга 0,40, отсев 89,4 %, 2/3 → 12 % | верно | В анализе программы 13 против 73; замер только на 6-й неделе | [PMC8987418](https://pmc.ncbi.nlm.nih.gov/articles/PMC8987418/) |
| Hands-off — «единственное найденное прямое испытание онлайн-программы» | неточно | Это единственное РКИ многомодульной программы; есть ещё РКИ коротких онлайн-вмешательств (Todorovic) и пилот книги самопомощи — они же названы в facts-science | [метаанализ](https://pmc.ncbi.nlm.nih.gov/articles/PMC12231474/) |
| Todorovic: 946 чел. (science) и «смысл жизни», 711 чел. (mechanics) | неточно / противоречие | Это **одно** исследование (DOI 10.1080/26929953.2023.2272613). В аннотации n=711 (946 — число в таблице метаанализа), контроль — отвлечение; лучший результат у «смысла жизни», эффект на вызванную тягу сразу, выборка неклиническая. По OpenAlex статья в открытом доступе; полный текст не читал | [OpenAlex](https://api.openalex.org/works/doi:10.1080/26929953.2023.2272613), [Гронинген](https://www.rug.nl/gmw/news/231128-betekenisvol-leven?lang=en) |
| ACT, 28 мужчин, −93 % против −21 % | верно | | [PubMed](https://pubmed.ncbi.nlm.nih.gov/27157029) |
| Prause & Binnie: 28,9 % (opened=false); в competitors «587 активных участников NoFap, почти 30 %» | неточно | 28,9 % — доля среди тех, кто пробовал Reboot и срывался, с суицидальными чувствами после последнего срыва. Выборка набрана рекламой среди слышавших о Reboot (PsyPost пишет 417, Medical Xpress — 587), не «активные участники». Обе строки — одно исследование. Полный текст не открылся (503) | [PsyPost](https://www.psypost.org/greater-engagement-with-anti-masturbation-groups-linked-to-higher-rates-of-depression-anxiety-and-suicidal-feelings/), [аннотация](https://journals.sagepub.com/doi/abs/10.1177/13634607231157070) |
| Миф про тестостерон: 28 чел., отозвана в 2021 (opened=false) | верно | Отозвана из-за повторной публикации, не из-за метода; «45 %» — это 145,7 % от исходного в один пик | [Snopes](https://www.snopes.com/fact-check/increase-testosterone-45-percent/) |
| РКИ 7 дней воздержания, 176 чел. (opened=false) | верно | Участники — студенты бакалавриата | [PMC9847461](https://pmc.ncbi.nlm.nih.gov/articles/PMC9847461/) |
| Метаанализ 111 выборок (26.08.2026) | верно | | [DOI](https://doi.org/10.1016/j.abrep.2026.100741) |
| 104 дневника, срыв у 55, подавление мыслей усиливает тягу | верно | | [PMC7889567](https://pmc.ncbi.nlm.nih.gov/articles/PMC7889567/) |
| No Fap Community: 1,18 тыс., «дата последнего поста не видна» | неточно | Подписчики верны. Дата видна: №812 — 27.08.2026; в 2026 посты редкие и часто не по теме (футбол). «Главный русский хаб» фактически спит | [t.me/s/nofapcom](https://t.me/s/nofapcom) |
| Чат: 129 участников, онлайн 2 | верно | | [t.me/nofapchat](https://t.me/nofapchat) |
| NoFap News 258, «Мужское» 157, hub 2 | верно | Последние посты: 05.2025, 10.2025, 09.2024; neverelapse — 12.2024 | [t.me/s/nofapnews](https://t.me/s/nofapnews) |
| «Тот парень с порнозависимостью», 33 574 (opened=false) | неверно (цифра и смысл) | Telemetr 24.12.2026: 31 827. Последние посты — новости порноиндустрии и о секс-работе, не помощь бросающим: это не аудитория продукта. Адрес на Telemetr скрыт; t.me/cumtomychannel канала не показывает | [Telemetr](https://telemetr.me/content/cumtomychannel) |
| Т—Ж: ~22 тыс. просмотров, 33 комментария, 15.09.2025 | верно | | [Т—Ж](https://t-j.ru/psy-club-porno-stanovitsia-tsentrom-zhizni/) |
| Азбука веры, вопрос 19.11.2026 | верно | | [azbyka](https://azbyka.ru/vopros/chto-delat-esli-strast-ne-otpuskaet/) |
| TikTok, правила с 24.09.2026 | верно | | [TikTok](https://www.tiktok.com/community-guidelines/en/sensitive-mature-themes) |
| YouTube: порно запрещено, образовательное можно, 18+ | верно | | [YouTube](https://support.google.com/youtube/answer/2802002?hl=en) |
| Instagram не рекомендует «намекающее» (opened=false) | не проверить | Страница справки отдаёт только заголовок / 400 | [help](https://help.instagram.com/613868662393739) |
| «corn» вместо porn (opened=false) | верно для английского | Есть у Later и Sprout Social; про охват и русские замены данных нет | [Later](https://later.com/social-media-glossary/algospeak/) |
| «Инструмента на русском в топе не видно» (opened=false) | не проверить | Выдача из США; App Store уже даёт Reboot и BlockP на русском, есть бот Step by Step | — |
| «Записали на камеру — пустая угроза» (opened=false) | неточно (мелко) | Источник: «почти всегда блеф» (24.06.2026) | [Malwarebytes](https://www.malwarebytes.com/ru/blog/scams/2026/06/total-access-to-all-your-devices-sextortion-scammers-strike-again) |
| Quitbro: ~23 тыс. email, годы рождения, ответы, дата срыва | верно | 22 874 адреса; в описании «allegedly», запись помечена IsVerified | [HIBP](https://haveibeenpwned.com/breach/Quitbro) |
| Бот удаляет сообщения только моложе 48 часов | верно | | [Bot API](https://core.telegram.org/bots/api) |
| Обычные чаты на серверах Telegram, не сквозное; секретные — отдельно; автоудаление, очистка у обоих | верно | | [privacy](https://telegram.org/privacy), [faq](https://telegram.org/faq) |
| Правила разработчиков: согласие, шифрование, удаление, без спама | верно | | [bot-developers](https://telegram.org/tos/bot-developers) |
| Семейный DNS 1.1.1.3 и CleanBrowsing Family (режет VPN и Reddit) | верно | | [Cloudflare](https://developers.cloudflare.com/1.1.1.1/setup/), [CleanBrowsing](https://cleanbrowsing.org/filters) |
| Brown: LLM с КПТ-промптом нарушают этику, 15 рисков | верно | | [Brown](https://www.brown.edu/news/2025-10-21/ai-mental-health-ethics) |

## 2. Что поправить в выводах

1. Убрать QUITTR из действующих конкурентов; добавить Moment (OTM App LLC). Пустое место «без серий и без слова "зависимость"» на английском уже занимает Moment; на русском это не проверялось.
2. Не считать «Тот парень…» крупнейшим каналом целевой аудитории, а No Fap Community — живым хабом.
3. В вариантах с залогом не опираться на Halpern как на чистый залог.
