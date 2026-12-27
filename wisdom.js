/* ============================================================
   Skolar — Wisdom

   A calm collection of reflections, read one at a time.

   What this module owns:
     - The 30 curated reflections and their attribution.
     - The stream and theme labels used by the screen.
     - Choosing the daily reflection, the next one and a random one.
     - Favourites: storage, validation and toggling.

   What it deliberately does not do:
     - No DOM, no rendering, no page code. index.html builds the screen.
     - No network. Every reflection is in this file, so it works offline.
     - No invented quotations. Each entry names a source and a licence.
   ============================================================ */

(function (root, factory) {
    var api = factory();

    if (typeof module === "object" && module && module.exports) {
        module.exports = api;
    }

    if (root && typeof root === "object") {
        root.SkolarWisdom = api;
    }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    var WISDOM_STORAGE_KEY = "skolar.wisdomFavourites";
    var WISDOM_MAX_FAVOURITES = 500;
    var WISDOM_MAX_ID_LENGTH = 200;

    var STREAMS = [
        { id: "philosophy", label: "Philosophers and thinkers" },
        { id: "writers", label: "Writers and leaders" },
        { id: "scripture", label: "Biblical wisdom" }
    ];

    var THEMES = [
        { id: "perspective", label: "Perspective" },
        { id: "character", label: "Character" },
        { id: "courage", label: "Courage" },
        { id: "attention", label: "Attention" },
        { id: "relationships", label: "Relationships" },
        { id: "perseverance", label: "Perseverance" },
        { id: "faith", label: "Faith" }
    ];

    var PUBLIC_DOMAIN = "Public domain.";
    var OWN_TRANSLATION = "Public domain text; this English wording is our own translation.";

    /* The King James Version is not free of rights everywhere. The note says
       where the text is public domain and where it is not, and it does not
       claim a general public-domain status. The acknowledgement below is the
       wording Cambridge University Press asks users to print. The screen
       shows it beside every King James passage. */
    var KJV_ACKNOWLEDGEMENT = "Scripture quotations from The Authorized (King James) Version. " +
        "Rights in the Authorized Version in the United Kingdom are vested in the Crown. " +
        "Reproduced by permission of the Crown's patentee, Cambridge University Press.";
    var KJV = "King James Version (1611; 1769 text). Rights differ by jurisdiction: " +
        "public domain in the United States; in the United Kingdom the rights in the Authorized " +
        "Version are vested in the Crown and administered by Cambridge University Press. " +
        KJV_ACKNOWLEDGEMENT;

    /* Each entry keeps its source and its licence note next to the text, so a
       later editor can check the quotation without guessing. Wording marked
       "our own translation" is a fresh rendering of the public-domain
       original. Where an entry uses a published translation, the licence names
       the translator. No published translation is presented as our own. */
    var ENTRIES = [
        {
            id: "socrates-examined-life",
            text: "The unexamined life is not worth living.",
            author: "Socrates",
            source: "Plato, Apology 38a5–6",
            stream: "philosophy",
            themes: ["perspective", "character"],
            licence: OWN_TRANSLATION,
            context: "Socrates says this at his trial, when he could have asked for a milder penalty. It is not a slogan about being clever. It is a question to keep asking: what is my life actually for?"
        },
        {
            id: "aristotle-practice-of-virtue",
            text: "We become just by doing just acts, temperate by doing temperate acts, brave by doing brave acts.",
            author: "Aristotle",
            source: "Nicomachean Ethics, Book II, chapter 1 (1103b)",
            stream: "philosophy",
            themes: ["character", "perseverance"],
            licence: "Public domain. Translation by W. D. Ross (1908), also public domain.",
            context: "Aristotle thinks character is not a gift you are born with. It is a habit you build. Small repeated actions shape the kind of person you become. Habit is not the whole story: illness, money and luck also shape a life."
        },
        {
            id: "epictetus-opinions",
            text: "People are disturbed not by things, but by the opinions they hold about them.",
            author: "Epictetus",
            source: "Enchiridion, chapter 5",
            stream: "philosophy",
            themes: ["perspective", "attention"],
            licence: OWN_TRANSLATION,
            context: "A Stoic claim about where distress begins. What happens is often outside your control. The story you tell yourself about it is not. This is not a claim that pain is only in the mind."
        },
        {
            id: "marcus-aurelius-colour-of-thoughts",
            text: "The soul is dyed by its thoughts.",
            author: "Marcus Aurelius",
            source: "Meditations, Book 5, chapter 16",
            stream: "philosophy",
            themes: ["attention", "character"],
            licence: OWN_TRANSLATION,
            context: "A Roman emperor wrote this to himself, as a private reminder. What you give your attention to, again and again, slowly colours your mood. He wrote it as an aim, not as a way to judge other people."
        },
        {
            id: "seneca-time-is-ours",
            text: "All things are another's; time alone is ours.",
            author: "Seneca",
            source: "Letters to Lucilius, Letter 1, section 3",
            stream: "philosophy",
            themes: ["attention", "perspective"],
            licence: OWN_TRANSLATION,
            context: "Seneca opens his letters with a warning to a friend: time is the one possession people give away most freely. These words come a little way into that first letter, after he has told his friend to claim his own life back."
        },
        {
            id: "gita-action-not-fruit",
            text: "Your business is with action alone; not by any means with fruit.",
            author: "Bhagavad Gita",
            source: "Bhagavad Gita 2:47; trans. K. T. Telang, Sacred Books of the East, vol. 8 (1882)",
            stream: "philosophy",
            themes: ["perseverance", "perspective"],
            licence: "Public domain. The Sanskrit original and Telang's English translation (1882) are both public domain.",
            context: "Krishna speaks these words to a prince who is frozen before a battle. Do the work that is yours, he says, without holding it hostage to the result. This is not a promise that effort will be paid. It is a way to keep acting when the outcome is not in your hands."
        },
        {
            id: "laozi-knowing-yourself",
            text: "Knowing others is cleverness; knowing yourself is clear sight.",
            author: "Laozi",
            source: "Tao Te Ching, chapter 33",
            stream: "philosophy",
            themes: ["perspective", "character"],
            licence: OWN_TRANSLATION,
            context: "The Tao Te Ching keeps returning to self-knowledge. Reading other people well is useful. Seeing yourself honestly is rarer and harder."
        },
        {
            id: "augustine-restless-heart",
            text: "Thou madest us for Thyself, and our heart is restless, until it repose in Thee.",
            author: "Augustine of Hippo",
            source: "Confessions, Book I, chapter 1; trans. E. B. Pusey (1838)",
            stream: "philosophy",
            themes: ["perspective", "faith"],
            licence: "Public domain. The Latin original and Pusey's English translation (1838) are both public domain.",
            context: "Augustine was born in North Africa and wrote this at the start of a long account of his own searching. Here rest means being at peace, not stopping work. He is saying that a person can look everywhere for a home and still feel unsettled."
        },
        {
            id: "ptahhotep-counsel-with-the-unlearned",
            text: "Be not proud because thou art learned; but discourse with the ignorant man, as with the sage. For no limit can be set to skill, neither is there any craftsman that possesseth full advantages.",
            author: "Ptahhotep",
            source: "The Instruction of Ptahhotep, maxim 1 (Papyrus Prisse), excerpt; trans. Battiscombe G. Gunn (1906), p. 42",
            stream: "philosophy",
            themes: ["character", "relationships"],
            licence: "Ancient Egyptian source text. Battiscombe G. Gunn's 1906 English translation is public domain in the United States. Copyright status may differ by jurisdiction; check local law before reuse.",
            context: "A high official of ancient Egypt gives advice to his son. The oldest copy of this teaching was written about 1850 BCE. Ptahhotep says that learning does not make a person complete, so speak with an unlearned person as you would with a sage. \"Ignorant\" is Gunn's word for a person with little schooling. It is not a judgement of their worth."
        },
        {
            id: "montaigne-room-of-our-own",
            text: "We must keep a back shop, wholly our own and entirely free, where we settle our true liberty and our main solitude.",
            author: "Michel de Montaigne",
            source: "Essays, Book I, chapter 39, \"Of Solitude\" (chapter 38 in the 1685 Cotton translation)",
            stream: "philosophy",
            themes: ["attention", "perspective"],
            licence: "Public domain text. The English follows the public-domain Cotton–Hazlitt translation (1877).",
            context: "Montaigne means a private place to think, not a literal room. His image is a small shop at the back of a busy one: somewhere other people's expectations cannot reach. It is not a call to leave people behind."
        },
        {
            id: "tennyson-love-and-loss",
            text: "I hold it true, whate'er befall; I feel it, when I sorrow most; 'Tis better to have loved and lost than never to have loved at all.",
            author: "Alfred, Lord Tennyson",
            source: "In Memoriam A. H. H. (1850), canto 27",
            stream: "writers",
            themes: ["relationships", "perspective"],
            licence: PUBLIC_DOMAIN + " First published in 1850.",
            context: "Tennyson wrote this long poem over many years after his closest friend died suddenly at twenty-two. The line does not make grief small or tidy. It says that love was worth having, even when losing it hurts."
        },
        {
            id: "thoreau-live-deliberately",
            text: "I went to the woods because I wished to live deliberately, to front only the essential facts of life, and see if I could not learn what it had to teach, and not, when I came to die, discover that I had not lived.",
            author: "Henry David Thoreau",
            source: "Walden (1854), \"Where I Lived, and What I Lived For\"",
            stream: "writers",
            themes: ["attention", "perspective"],
            licence: PUBLIC_DOMAIN + " First published in 1854.",
            context: "Thoreau spent two years in a small cabin to find out which parts of a busy life he actually needed. The experiment was about attention, not escaping people."
        },
        {
            id: "douglass-made-a-man",
            text: "You have seen how a man was made a slave; you shall see how a slave was made a man.",
            author: "Frederick Douglass",
            source: "Narrative of the Life of Frederick Douglass (1845), chapter 10",
            stream: "writers",
            themes: ["courage", "perseverance"],
            licence: PUBLIC_DOMAIN + " First published in 1845.",
            context: "Douglass writes after resisting a brutal overseer. The sentence is a turning point in the book: learning and resistance are how he reclaims himself."
        },
        {
            id: "lincoln-think-anew",
            text: "The dogmas of the quiet past are inadequate to the stormy present. The occasion is piled high with difficulty, and we must rise with the occasion. As our case is new, so we must think anew, and act anew.",
            author: "Abraham Lincoln",
            source: "Annual Message to Congress, 1 December 1862",
            stream: "writers",
            themes: ["courage", "perseverance"],
            licence: PUBLIC_DOMAIN + " A United States government speech from 1862.",
            context: "Lincoln spoke to a Congress that wanted old answers for a new war. The line is a warning against repeating a familiar argument because it feels safe."
        },
        {
            id: "austen-universally-acknowledged",
            text: "It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.",
            author: "Jane Austen",
            source: "Pride and Prejudice (1813), chapter 1",
            stream: "writers",
            themes: ["perspective", "relationships"],
            licence: PUBLIC_DOMAIN + " First published in 1813.",
            context: "The joke is in the word \"truth\". Austen opens the novel with a sentence that sounds like a law and is really a rumour. It invites you to check what you accept as obvious."
        },
        {
            id: "bronte-independent-will",
            text: "I am no bird; and no net ensnares me: I am a free human being with an independent will.",
            author: "Charlotte Brontë",
            source: "Jane Eyre (1847), chapter 23",
            stream: "writers",
            themes: ["courage", "character"],
            licence: PUBLIC_DOMAIN + " First published in 1847.",
            context: "Jane says this to a man who is trying to decide her future for her. The image is simple: a bird can be caught, and she will not be."
        },
        {
            id: "eliot-less-difficult",
            text: "What do we live for, if it is not to make life less difficult to each other?",
            author: "George Eliot",
            source: "Middlemarch (1871–72), chapter 72",
            stream: "writers",
            themes: ["relationships", "character"],
            licence: PUBLIC_DOMAIN + " First published in 1871–72.",
            context: "Dorothea says this to her uncle and Sir James, when they want her to drop a friend in trouble. Her answer to a large question is small and practical: make things easier for the person nearby."
        },
        {
            id: "booker-t-washington-obstacles",
            text: "I have learned that success is to be measured not so much by the position that one has reached in life as by the obstacles which he has overcome while trying to succeed.",
            author: "Booker T. Washington",
            source: "Up from Slavery (1901), chapter II",
            stream: "writers",
            themes: ["perseverance", "courage"],
            licence: PUBLIC_DOMAIN + " First published in 1901.",
            context: "Washington was born into slavery and later led a college. His measure of success is about the distance travelled, not the height reached. Many obstacles are not of a person's own making, and he knew that better than most."
        },
        {
            id: "whitman-contain-multitudes",
            text: "Do I contradict myself? Very well then I contradict myself, (I am large, I contain multitudes.)",
            author: "Walt Whitman",
            source: "Leaves of Grass (1881–82 edition), \"Song of Myself\", section 51",
            stream: "writers",
            themes: ["perspective", "character"],
            licence: PUBLIC_DOMAIN + " First published in this form in 1881.",
            context: "Whitman refuses to be a tidy, single thing. The line is a comfort for anyone who feels inconsistent: a person can hold more than one truth."
        },
        {
            id: "roosevelt-in-the-arena",
            text: "The credit belongs to the man who is actually in the arena, whose face is marred by dust and sweat and blood; who strives valiantly; who errs, who comes short again and again.",
            author: "Theodore Roosevelt",
            source: "\"Citizenship in a Republic\", speech at the Sorbonne, 23 April 1910",
            stream: "writers",
            themes: ["courage", "perseverance"],
            licence: PUBLIC_DOMAIN + " Published in 1910, so its copyright has expired.",
            context: "Roosevelt defends the person who tries and fails over the person who only comments. The arena is any place where effort can be seen and judged. Trying is not a guarantee of success, and effort is not always rewarded fairly."
        },
        {
            id: "proverbs-trust-with-all-thine-heart",
            text: "Trust in the LORD with all thine heart; and lean not unto thine own understanding. In all thy ways acknowledge him, and he shall direct thy paths.",
            author: "Proverbs",
            source: "Proverbs 3:5–6 (KJV)",
            stream: "scripture",
            themes: ["faith", "perspective"],
            licence: KJV,
            context: "A well-known call to trust that is larger than your own view of the situation. It does not ask you to stop thinking. It asks you to stop thinking that you see everything."
        },
        {
            id: "ecclesiastes-a-season",
            text: "To every thing there is a season, and a time to every purpose under the heaven.",
            author: "Ecclesiastes",
            source: "Ecclesiastes 3:1 (KJV)",
            stream: "scripture",
            themes: ["perspective", "faith"],
            licence: KJV,
            context: "The writer lists births, deaths, planting and uprooting. He does not promise that every hard season will pass on schedule. He says that human life has limits and turning points that we do not control, and that this is true for everyone."
        },
        {
            id: "micah-do-justly",
            text: "He hath shewed thee, O man, what is good; and what doth the LORD require of thee, but to do justly, and to love mercy, and to walk humbly with thy God?",
            author: "Micah",
            source: "Micah 6:8 (KJV)",
            stream: "scripture",
            themes: ["character", "faith"],
            licence: KJV,
            context: "A short summary of a long law. Justice, mercy and humility are concrete enough to check your week against."
        },
        {
            id: "psalm-be-still",
            text: "Be still, and know that I am God…",
            author: "Psalm 46",
            source: "Psalm 46:10 (KJV)",
            stream: "scripture",
            themes: ["attention", "faith"],
            licence: KJV,
            context: "The psalm is set in noise and threat. Stillness here is not passivity. It is the pause that lets you remember who is in charge."
        },
        {
            id: "matthew-take-no-thought",
            text: "Take therefore no thought for the morrow: for the morrow shall take thought for the things of itself. Sufficient unto the day is the evil thereof.",
            author: "Jesus of Nazareth",
            source: "Matthew 6:34 (KJV)",
            stream: "scripture",
            themes: ["faith", "attention"],
            licence: KJV,
            context: "From the Sermon on the Mount, about worry. The instruction is not to ignore the future. It is to stop paying today's attention to tomorrow's trouble. It is not a rebuke to anyone who is anxious, or who faces real hardship today."
        },
        {
            id: "james-swift-to-hear",
            text: "Wherefore, my beloved brethren, let every man be swift to hear, slow to speak, slow to wrath.",
            author: "James",
            source: "James 1:19 (KJV)",
            stream: "scripture",
            themes: ["relationships", "character"],
            licence: KJV,
            context: "Three speeds for a conversation: listen fast, speak slower, get angry slowest. It is practical advice for almost any argument."
        },
        {
            id: "corinthians-greatest-of-these",
            text: "And now abideth faith, hope, charity, these three; but the greatest of these is charity.",
            author: "Paul",
            source: "1 Corinthians 13:13 (KJV)",
            stream: "scripture",
            themes: ["relationships", "faith"],
            licence: KJV,
            context: "The end of the chapter on love, read at many weddings. Paul puts love above faith and hope, the two things people often think decide a life."
        },
        {
            id: "philippians-think-on-these-things",
            text: "Finally, brethren, whatsoever things are true, whatsoever things are honest, whatsoever things are just, whatsoever things are pure, whatsoever things are lovely, whatsoever things are of good report; if there be any virtue, and if there be any praise, think on these things.",
            author: "Paul",
            source: "Philippians 4:8 (KJV)",
            stream: "scripture",
            themes: ["attention", "character"],
            licence: KJV,
            context: "A list to fill your attention with on purpose. The verse assumes that what you dwell on quietly shapes what you become."
        },
        {
            id: "proverbs-soft-answer",
            text: "A soft answer turneth away wrath: but grievous words stir up anger.",
            author: "Proverbs",
            source: "Proverbs 15:1 (KJV)",
            stream: "scripture",
            themes: ["relationships", "character"],
            licence: KJV,
            context: "One line about the temperature of a conversation. The first reply often decides whether an argument cools or grows."
        },
        {
            id: "galatians-not-weary",
            text: "And let us not be weary in well doing: for in due season we shall reap, if we faint not.",
            author: "Paul",
            source: "Galatians 6:9 (KJV)",
            stream: "scripture",
            themes: ["perseverance", "faith"],
            licence: KJV,
            context: "Written for people doing good work with no visible result yet. It offers hope, not a promise that good work always succeeds on our timetable."
        }
    ];

    function isPlainObject(value) {
        return !!value && typeof value === "object" && !Array.isArray(value);
    }

    /* The short credit that stays visible beside a King James passage.
       Entries that use another text get an empty string, so the screen can
       leave the line out. */
    function licenceNotice(entry) {
        if (!entry || typeof entry.licence !== "string") {
            return "";
        }

        return entry.licence.indexOf(KJV_ACKNOWLEDGEMENT) !== -1 ? KJV_ACKNOWLEDGEMENT : "";
    }

    function copyEntry(entry) {
        return {
            id: entry.id,
            text: entry.text,
            author: entry.author,
            source: entry.source,
            stream: entry.stream,
            themes: entry.themes.slice(),
            licence: entry.licence,
            context: entry.context
        };
    }

    function normalisePool(pool) {
        return Array.isArray(pool) && pool.length ? pool : ENTRIES;
    }

    function entries() {
        return ENTRIES.map(copyEntry);
    }

    function entryById(id) {
        for (var i = 0; i < ENTRIES.length; i++) {
            if (ENTRIES[i].id === id) {
                return copyEntry(ENTRIES[i]);
            }
        }

        return null;
    }

    function entriesByStream(streamId) {
        return ENTRIES.filter(function (entry) {
            return entry.stream === streamId;
        }).map(copyEntry);
    }

    function entriesByTheme(themeId) {
        return ENTRIES.filter(function (entry) {
            return entry.themes.indexOf(themeId) !== -1;
        }).map(copyEntry);
    }

    function streams() {
        return STREAMS.map(function (item) {
            return { id: item.id, label: item.label };
        });
    }

    function themes() {
        return THEMES.map(function (item) {
            return { id: item.id, label: item.label };
        });
    }

    function streamLabel(id) {
        for (var i = 0; i < STREAMS.length; i++) {
            if (STREAMS[i].id === id) {
                return STREAMS[i].label;
            }
        }

        return "";
    }

    function themeLabel(id) {
        for (var i = 0; i < THEMES.length; i++) {
            if (THEMES[i].id === id) {
                return THEMES[i].label;
            }
        }

        return "";
    }

    /* ----------------------------------------------------------
       Daily selection

       The day number is the UTC calendar day since 1 January 1970.
       Two devices in different time zones can still agree on the same
       reflection for the same date key, and a reload never changes it.
       ---------------------------------------------------------- */

    function toDate(value) {
        if (value instanceof Date) {
            return isNaN(value.getTime()) ? null : value;
        }

        if (typeof value === "string" && value) {
            var parsed = new Date(value.length === 10 ? value + "T00:00:00.000Z" : value);

            return isNaN(parsed.getTime()) ? null : parsed;
        }

        return null;
    }

    function dayNumber(date) {
        var value = toDate(date);

        if (!value) {
            return null;
        }

        return Math.floor(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()) / 86400000);
    }

    function dayKey(date) {
        var day = dayNumber(date);

        if (day === null) {
            return null;
        }

        return new Date(day * 86400000).toISOString().slice(0, 10);
    }

    function dailyEntry(date, pool) {
        var list = normalisePool(pool);
        var day = dayNumber(date);

        if (day === null) {
            return copyEntry(list[0]);
        }

        var index = ((day % list.length) + list.length) % list.length;

        return copyEntry(list[index]);
    }

    function nextEntry(id, pool) {
        var list = normalisePool(pool);
        var index = -1;

        for (var i = 0; i < list.length; i++) {
            if (list[i].id === id) {
                index = i;
                break;
            }
        }

        return copyEntry(list[(index + 1) % list.length]);
    }

    function randomEntry(pool, random) {
        var list = normalisePool(pool);
        var value = typeof random === "function" ? random() : 0;

        if (typeof value !== "number" || !isFinite(value) || value < 0 || value >= 1) {
            value = 0;
        }

        return copyEntry(list[Math.floor(value * list.length)]);
    }

    /* ----------------------------------------------------------
       Favourites

       Stored as a JSON array of entry ids under one key. A broken or
       missing value reads as an empty list, never as an error page.
       ---------------------------------------------------------- */

    function normaliseFavourites(value) {
        if (!Array.isArray(value)) {
            return [];
        }

        var seen = Object.create(null);
        var list = [];

        for (var i = 0; i < value.length && list.length < WISDOM_MAX_FAVOURITES; i++) {
            var item = value[i];

            if (typeof item !== "string") {
                continue;
            }

            var id = item.trim();

            if (!id || id.length > WISDOM_MAX_ID_LENGTH || seen[id]) {
                continue;
            }

            seen[id] = true;
            list.push(id);
        }

        return list;
    }

    function loadFavourites(storage) {
        if (!storage || typeof storage.getItem !== "function") {
            return [];
        }

        try {
            var raw = storage.getItem(WISDOM_STORAGE_KEY);

            if (!raw) {
                return [];
            }

            return normaliseFavourites(JSON.parse(raw));
        } catch (error) {
            return [];
        }
    }

    function saveFavourites(storage, list) {
        if (!storage || typeof storage.setItem !== "function") {
            return false;
        }

        try {
            storage.setItem(WISDOM_STORAGE_KEY, JSON.stringify(normaliseFavourites(list)));

            return true;
        } catch (error) {
            return false;
        }
    }

    function isFavourite(storage, id) {
        return loadFavourites(storage).indexOf(id) !== -1;
    }

    function toggleFavourite(storage, id) {
        var current = loadFavourites(storage);

        if (typeof id !== "string" || !id) {
            return { ok: false, saved: false, favourites: current };
        }

        var wasSaved = current.indexOf(id) !== -1;
        var next = wasSaved
            ? current.filter(function (item) {
                return item !== id;
            })
            : current.concat([id]);

        if (!saveFavourites(storage, next)) {
            return { ok: false, saved: wasSaved, favourites: current };
        }

        return { ok: true, saved: !wasSaved, favourites: next };
    }

    function clearFavourites(storage) {
        return saveFavourites(storage, []);
    }

    return {
        WISDOM_STORAGE_KEY: WISDOM_STORAGE_KEY,
        WISDOM_MAX_FAVOURITES: WISDOM_MAX_FAVOURITES,
        KJV_ACKNOWLEDGEMENT: KJV_ACKNOWLEDGEMENT,
        CONTENT: ENTRIES,
        entries: entries,
        entryById: entryById,
        entriesByStream: entriesByStream,
        entriesByTheme: entriesByTheme,
        streams: streams,
        themes: themes,
        streamLabel: streamLabel,
        themeLabel: themeLabel,
        dayNumber: dayNumber,
        dayKey: dayKey,
        dailyEntry: dailyEntry,
        nextEntry: nextEntry,
        randomEntry: randomEntry,
        licenceNotice: licenceNotice,
        normaliseFavourites: normaliseFavourites,
        loadFavourites: loadFavourites,
        saveFavourites: saveFavourites,
        isFavourite: isFavourite,
        toggleFavourite: toggleFavourite,
        clearFavourites: clearFavourites
    };
});
