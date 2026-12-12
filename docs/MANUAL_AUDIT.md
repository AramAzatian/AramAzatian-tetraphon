# Сверка с мануалом (OS 1.12)

Статус по главам мануала. «Есть» — сделано и покрыто тестами (`tptest`, `uitest`, `BridgeTest`).
«Адаптировано» — функция железа заменена программным аналогом. Вторая сверка (после первой сборки)
добавила то, что отмечено **(доб.)**.

| Глава | Что | Статус |
|---|---|---|
| 3 Панель | все клавиши, 8 энкодеров, LEVEL/DATA, MAIN VOLUME, светодиоды страниц, экран | Есть (раскладка по мануалу, свой стиль) |
| 4 Голоса и эффекты | 16 голосов, send FX (delay/reverb/chorus), мастер-компрессор и овердрайв | Есть |
| 5 Структура данных | проекты, 8 банков × 16 паттернов, kit в паттерне, библиотека 2048 пресетов / 128 китов, пул 128 | Есть |
| 6.2 Редактирование | VALUE JUMP (FUNC+энкодер), CONTROL ALL (TRK+энкодер, NO — откат) | Есть |
| 6.3–6.5 | быстрый скролл, COPY/CLEAR/PASTE, экран имени и pop-up имя | Есть |
| 6.6–6.9 | Overbridge, Outbox, class compliant, Transfer | Адаптировано: аудио/MIDI через хост (плагин) или Web Audio/Web MIDI, бэкапы — файлы |
| 7 Быстрый старт | пресеты, демо-паттерны, KEYBOARD, MUTE, TEMPO, метроном | Есть (свои 32 пресета и демо-проект) |
| 8 Клавиши и режимы | TRIG keys, KEYBOARD (scale, root, fold, аккорды), KEYBOARD SETUP, MUTE (global/pattern), TRIG MODE (chromatic / velocity / retrigs / preset pool) | Есть; живые ретриги в TRIG MODE RETRIGS **(доб.)** |
| 9 Пресеты | +Drive библиотека, PRESET/KIT menu (load/save/manage/pool), SETUP (kit/track), ARP | Есть |
| 10 Секвенсор | grid/live/step запись, NOTE EDIT, euclid, VOICE SETUP, micro timing, retrigs, quantize, PAGE SETUP, p-locks, preset locks, условия, FILL, temp save/reload, транспозиции, SONG, PERFORM KIT | Есть; транспозиция паттерна применяется при отпускании PTN **(доб.)** |
| 11 Параметры трека | TRIG, SYN (4 машины + MIDI), FLTR (6 типов), AMP, FX, MOD (3 LFO) | Есть |
| 12 Send FX и микшер | delay, reverb, chorus, compressor, internal mixer, FX mixer, external mixer (dual mono) | Есть |
| 13.1–13.3 | PROJECT, SONG, PATTERN | Есть |
| 13.4 MIDI CONFIG | SYNC (clock send **(доб.)** / clock receive **(доб.)**, transport, program change), PORT CONFIG (INPUT FROM, OUTPUT TO, OUTPUT CH, PARAM OUTPUT CC/NRPN, ENCODER DEST, TRIG KEY DEST, MUTE DEST **(доб.)**), CHANNELS | Есть; TURBO SPEED и DIN 24/48 — не нужны в софте |
| 13.5 SYSEX DUMP | отправка / приём проекта, паттерна, пресета **(доб.)** | Адаптировано: файлы `.json` (диалоги ОС в приложении) |
| 13.6 AUDIO ROUTING | TO MAIN, TO SEND FX, USB OUT (main / треки / вход / off), PRE/POST | Есть (USB OUT = aux-выход плагина); USB IN, INT TO MAIN, USB TO MAIN — функции USB-звуковой карты железа, в софте заменены входом/выходом хоста |
| 13.7 PERSONALIZE | LED INTENSITY, LED BACKLIGHT, REMEMBER SUBPAGE, U/D KEY MODE, PAGE AUTOCOPY, NOTE PARAM, LIVE REC OVERDUB, PARAM LIVE REC, TRK SELECT, NOTE PREVIEW, NOTE EDIT MENU | Есть (всё кроме REMEMBER SUBPAGE / AUTOCOPY — **(доб.)**) |
| 13.8 SYSTEM | MASTER TUNE, FORMAT +DRIVE **(доб.)**; USB CONFIG и OS UPGRADE — железо | Есть / адаптировано |
| 14 STARTUP MENU | TEST MODE, EMPTY RESET, FACTORY RESET **(доб.)** | Адаптировано: SETTINGS > SYSTEM > STARTUP MENU |
| 16 Комбинации клавиш | все комбинации из главы, включая [TRK]+[TRIG]+[NO] (перезагрузка пресета) **(доб.)** и [SETTINGS]+[TRIG 1–3 / 9] **(доб.)** | Есть |
| Прил. C MIDI | полная таблица CC и NRPN: приём на каналах треков / AUTO / FX CONTROL, отправка с ручек | Есть **(доб.)** |
| Прил. D | назначения модуляции LFO для аудио- и MIDI-треков | Есть |

Найдено и исправлено во второй проходке: живые ретриги не работали; MIDI CC/NRPN не принимались и не
отправлялись; не было MIDI clock; не было настроек PORT CONFIG и части PERSONALIZE; нажатие TRIG не выбирало
трек (TRK SELECT NORMAL); сбой NOTE EDIT при смене шага под курсором (нашёл monkey-тест).

Найдено и исправлено в третьей проходке: KEYBOARD SETUP — режимы аккордов CENTER / SPREAD (с ручкой CENTER и
сдвигом центра [KEYBOARD]+[+]/[−]), CHORD MEMORY и экран LEARN, выбор формы аккорда TRIG 1–8; клавиша [KEYBOARD]
теперь включает режим по нажатию; OCTAVE из TRACK SETUP не применялась при живой игре.
Добавлено вне мануала: заставка при запуске, двойной тап по логотипу — руководство, долгий тап — выбор скина.
Тесты: движок 190/190 (и под ASan), bridge 15/15, UI-аудит + 1500 случайных нажатий + 20 000 хаотичных событий без пауз.

## Четвёртая проходка (медленная, глава за главой)
Найдено и сделано (около 45 пунктов):
- Движок: FILL на один цикл ([YES]+[PAGE]) с событием на UI; PRG CH SEND при смене паттерна; нота C0 на FX-канале = тап темпа;
  входящие ноты на AUTO-канале для записи (STEP REC аккордами, NOTE EDIT, ноты/велосити зажатых тригов).
- Секвенсор: замок на все триги страницы/трека ([TRIG]+[PAGE]/[TRK]); PAGE LOOP ([PAGE]+[TRIG 9–16], [PAGE]+[NO] сброс);
  стирание в живой записи [NO]+[TRIG]; STEP REC: NO удаляет, длина по удержанию YES, режим JUMP (REC+STOP дважды);
  микросдвиг всего трека; PRESET LOCK выбором LEVEL/DATA; копирование/вставка/очистка нескольких тригов, страниц,
  пресетов трека, параметров страницы, паттернов в режиме PTN, повторное действие = отмена.
- PTN: режим выбора по короткому нажатию, банки LEFT/RIGHT, создание цепочки (до 64), старая цепочка.
- TEMPO (PREP, SIG, PREROLL, METRO), NOTE EDIT (ручки E–H, сортировка, перестановка, MIDI-ввод),
  KEYBOARD SETUP хранится в паттерне (CONFIG для трека, BASS OCT/CENTER только где нужно), SONG EDIT (пустая песня,
  строки из цепочки, колонки, MUTE-редактор).
- Библиотека пресетов/китов/пула: банки, сортировка, фильтр по тегам, поиск, множественный выбор, защита от записи,
  операции (копия в банк, загрузка в пустые, переименование, теги, удаление, выбор неиспользуемых).
- SETTINGS: SAVE/RELOAD TO PROJ (целиком/кит/секвенция), менеджер проектов, SONG LOAD/SAVE, меню запуска
  (TEST MODE, EMPTY RESET, FACTORY RESET), микшер L/R при DUAL входах.
- Панель: нажатие энкодера (сброс замка, OFF у параметров, применение CC SEL), FUNC+удержание (имя CC, MIDI LEARN),
  красные клавиши страниц с замками, подсветка клавиатуры (аккордовые режимы гаснут, дубликаты в FOLDED синие),
  LED page loop и режима PTN, хранитель экрана (5 мин — затемнение, 60 мин — выключение).
Тесты: движок 194/194 (и под ASan), bridge 15/15, UI-аудит 12 новых проверок + хаос-тест.

## Пятая проходка (строчка за строчкой)
- 6.5 Экран имени: курсор [LEFT]/[RIGHT], символ [UP]/[DOWN] или LEVEL/DATA, [FUNC]+[NO] стирает, [FUNC]+[YES] пробел,
  удержание [FUNC] — сетка всех символов (выбор стрелками, вставка при отпускании), копия/вставка/очистка имени.
- 7.5.2 [TEMPO]+[YES] переключает метроном (раньше перехватывалось меню TEMPO).
- 10.5 [KEYBOARD]+[TRIG] в STEP REC больше не оставляет режим KEYBOARD включённым.
- 10.12.1 Предел 80 заблокированных параметров на паттерн.
- 10.12.2 PRESET LOCK: LEVEL/DATA при зажатом триге открывает список пула.
- 10.13.3 Во время песни вверху: номер песни, строка/всего, метка, паттерн и полоса прогресса строки.
- 9.6.2 KEY TRACKING / VELOCITY MOD / AT / PB / MW / BC: назначения A–D ждут [YES] ([NO] отменяет), LEVEL/DATA — проверка.
- 11.7 HOLD только в AHD, SUS/REL только в ADSR (на экране «-»). 11.9 SPH называется SLEW при волне RND.
- 12.5 Полоса подавления компрессора слева на странице COMPRESSOR; 12.6 уровни MIDI-треков недоступны.
- 13.1 128 слотов проектов, SAVE PROJECT AS выбирает слот, INIT NEW для пустого слота.
- A.2.1 / A.2.2 / B.3 Схема FM-алгоритма (операторы, выходы X/Y, обратная связь; для FM DRUM — выход шума) при повороте ALGO.
Тесты: UI-аудит 9 новых проверок + хаос-тест; движок не менялся (194/194 с прошлого прогона).
