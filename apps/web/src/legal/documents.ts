import { LEGAL_VERSION, type Language } from "@cadry/types";
import { LEGAL_CONTACT, LEGAL_JURISDICTION, LEGAL_OPERATOR } from "./config";

export type LegalDocId = "privacy" | "terms";

export interface LegalSection {
  title: string;
  paragraphs?: string[];
  list?: string[];
}

export interface LegalDocument {
  title: string;
  /** "Version of <date>" line under the title */
  version: string;
  intro: string;
  sections: LegalSection[];
}

/** Dates in the documents follow LEGAL_VERSION, so bumping it re-dates them */
function versionDate(lang: Language): string {
  return new Date(`${LEGAL_VERSION}T00:00:00Z`).toLocaleDateString(lang === "ru" ? "ru-RU" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function privacyRu(): LegalDocument {
  const op = LEGAL_OPERATOR.ru;
  return {
    title: "Политика конфиденциальности",
    version: `Редакция от ${versionDate("ru")}`,
    intro: `Здесь написано, какие данные собирает Cadry (мини-приложение в Telegram, сайт и бот), зачем, кто их видит и как их удалить.`,
    sections: [
      {
        title: "1. Кто обрабатывает данные",
        paragraphs: [
          `Оператор данных — ${op} (далее «мы»). По любым вопросам о данных пишите в Telegram: ${LEGAL_CONTACT}.`,
        ],
      },
      {
        title: "2. Какие данные мы собираем",
        list: [
          "Данные Telegram-аккаунта: идентификатор, имя, username, ссылка на фото профиля и язык интерфейса. Их передаёт Telegram, когда вы открываете Cadry.",
          "Видеокружок, который вы отправляете боту: на нём ваше лицо и голос. Кружок обязателен для профиля: он подтверждает, что за профилем стоит реальный человек.",
          "Данные профиля, которые вы вводите сами: имя, должность, город, опыт, навыки, текст «о себе», фото, email (по желанию).",
          "Резюме в PDF и текст, который мы из него извлекаем.",
          "Видеоответы на вопросы вакансий, которые вы записываете в боте при отклике, и их расшифровка в текст.",
          "Действия в сервисе: вакансии, отклики, избранное с заметками и этапами найма, сохранённые поиски, просмотры профилей, жалобы.",
          "Платежи: тариф, сумма в Telegram Stars и идентификатор платежа. Данные банковских карт мы не получаем: оплата проходит внутри Telegram.",
          "Технические данные: журналы сервера с IP-адресом, временем и адресом запроса.",
        ],
      },
      {
        title: "3. Зачем мы их используем",
        list: [
          "Показывать ваш профиль, кружок и резюме работодателям и рекрутерам, а вам — вакансии и кандидатов.",
          "Подбирать кандидатов под запрос и вакансию, в том числе с помощью AI (подробнее в разделе 5).",
          "Присылать уведомления в боте: об откликах, новых кандидатах, оплате.",
          "Принимать оплату тарифов и отвечать на вопросы по ней.",
          "Рассматривать жалобы, бороться со спамом, фейками и мошенничеством, защищать сервис.",
        ],
        paragraphs: ["Мы не продаём данные и не показываем рекламу на их основе."],
      },
      {
        title: "4. Основания обработки",
        paragraphs: [
          "Ваше согласие: вы даёте его на первом экране Cadry, до отправки кружка, и можете отозвать в любой момент, удалив аккаунт. Исполнение пользовательского соглашения: без данных профиля сервис не работает. Наши законные интересы: безопасность и модерация. Требования закона: учёт платежей.",
        ],
      },
      {
        title: "5. AI-функции",
        paragraphs: [
          "Для поиска, оценки откликов, разбора и сравнения кандидатов, черновиков вакансий и разбора профиля мы передаём текст профилей, резюме, вакансий и запросов модели Claude компании Anthropic, PBC (США). По условиям Anthropic данные, переданные через API, не используются для обучения моделей.",
          "Речь из видеоответов на вопросы вакансий переводится в текст сервисом распознавания речи OpenAI, L.L.C. (США). Расшифровку видит работодатель, которому вы откликнулись, и она учитывается в AI-оценке отклика. По условиям OpenAI данные, переданные через API, не используются для обучения моделей.",
          "AI оценивает только смысл сказанного и написанного. Лицо, внешность, возраст, акцент и голос AI не оценивает. Оценки AI — подсказка для человека: решение о найме принимает работодатель, а не алгоритм.",
        ],
      },
      {
        title: "6. Кто видит ваши данные",
        list: [
          "Другие пользователи Cadry видят ваш профиль: имя, фото, кружок, должность, город, опыт, навыки, «о себе» и резюме. Email, история платежей и жалобы не видны никому, кроме вас и нас.",
          "Владелец вакансии видит, кто откликнулся, а также ваши видеоответы на её вопросы и их расшифровку. Пользователи платных тарифов видят, кто смотрел их профиль.",
          "Файлы (кружки, фото, резюме) открываются по длинным случайным ссылкам. Любой, у кого есть такая ссылка, может открыть файл, поэтому не пересылайте ссылки тем, кому не доверяете.",
          "Подрядчики, без которых сервис не работает: Telegram (платформа, бот и платежи), Anthropic (AI-функции), OpenAI (распознавание речи в видеоответах), провайдеры хостинга и сети доставки контента. Они получают только то, что нужно для их задачи.",
          "Государственные органы — только по законному требованию.",
        ],
      },
      {
        title: "7. Передача за границу",
        paragraphs: [
          "Telegram, Anthropic и OpenAI обрабатывают данные за пределами вашей страны, в том числе в США. Давая согласие, вы соглашаетесь и с такой передачей.",
        ],
      },
      {
        title: "8. Сколько мы храним данные",
        list: [
          "Профиль, кружок, резюме, вакансии и остальные данные сервиса — пока существует аккаунт. После удаления аккаунта они стираются сразу.",
          "Резервные копии базы — не дольше 30 дней, после чего удалённые данные исчезают и из них.",
          "Записи о платежах (без привязки к аккаунту) — столько, сколько требует закон для учёта и возвратов.",
          "Журналы сервера — не дольше 30 дней.",
        ],
      },
      {
        title: "9. Ваши права",
        list: [
          "Узнать, какие данные о вас есть, и получить их копию — напишите нам.",
          "Исправить данные — сами в профиле или через нас.",
          "Удалить аккаунт и все данные: Профиль → Настройки → Удалить аккаунт. Это же отзывает согласие. Активная подписка при этом отменяется.",
          "Возразить против обработки или ограничить её — напишите нам.",
          "Пожаловаться в надзорный орган по защите персональных данных вашей страны.",
        ],
      },
      {
        title: "10. Безопасность",
        paragraphs: [
          "Данные передаются по HTTPS, хранилище файлов закрыто от прямого доступа, вход возможен только через подписанные Telegram данные. Полной защиты не даёт никто, но о серьёзной утечке мы сообщим затронутым пользователям.",
        ],
      },
      {
        title: "11. Возраст",
        paragraphs: ["Cadry предназначен для людей от 16 лет. Если вам меньше, не пользуйтесь сервисом."],
      },
      {
        title: "12. Изменения политики",
        paragraphs: [
          "Если политика существенно изменится, Cadry покажет новую редакцию и попросит принять её при следующем входе. Дата текущей редакции указана в начале.",
        ],
      },
    ],
  };
}

function privacyEn(): LegalDocument {
  const op = LEGAL_OPERATOR.en;
  return {
    title: "Privacy Policy",
    version: `Version of ${versionDate("en")}`,
    intro: `This explains what data Cadry (the Telegram mini app, the website and the bot) collects, why, who sees it and how to delete it.`,
    sections: [
      {
        title: "1. Who processes your data",
        paragraphs: [`The data controller is ${op} ("we"). For anything about your data, message us on Telegram: ${LEGAL_CONTACT}.`],
      },
      {
        title: "2. What we collect",
        list: [
          "Your Telegram account data: id, name, username, profile photo link and interface language. Telegram passes them when you open Cadry.",
          "The video note you send to the bot, which shows your face and voice. A profile requires one: it confirms a real person is behind it.",
          "Profile details you enter: name, job title, city, experience, skills, about text, photo and email (optional).",
          "Your PDF resume and the text we extract from it.",
          "Video answers to vacancy questions that you record in the bot when applying, and their transcripts.",
          "Your activity: vacancies, applications, shortlist with notes and hiring stages, saved searches, profile views and reports.",
          "Payments: plan, amount in Telegram Stars and payment id. We never receive card details: payment happens inside Telegram.",
          "Technical data: server logs with IP address, time and requested address.",
        ],
      },
      {
        title: "3. Why we use it",
        list: [
          "To show your profile, video note and resume to employers and recruiters, and to show you vacancies and candidates.",
          "To match candidates to searches and vacancies, including with AI (see section 5).",
          "To send bot notifications about applications, new candidates and payments.",
          "To take payments for plans and answer questions about them.",
          "To handle reports, fight spam, fakes and fraud, and keep the service secure.",
        ],
        paragraphs: ["We don't sell data and don't show ads based on it."],
      },
      {
        title: "4. Legal basis",
        paragraphs: [
          "Your consent, which you give on Cadry's first screen before sending a video note and can withdraw at any time by deleting your account. Performance of the terms of use: the service doesn't work without profile data. Our legitimate interests: security and moderation. Legal obligations: payment records.",
        ],
      },
      {
        title: "5. AI features",
        paragraphs: [
          "For search, applicant scoring, candidate analysis and comparison, vacancy drafts and profile reviews we send the text of profiles, resumes, vacancies and queries to the Claude model of Anthropic, PBC (USA). Under Anthropic's terms, data sent through its API isn't used to train models.",
          "Speech in your video answers to vacancy questions is turned into text by the speech recognition service of OpenAI, L.L.C. (USA). The employer you applied to sees the transcript, and it counts in the AI score of your application. Under OpenAI's terms, data sent through its API isn't used to train models.",
          "AI judges only the meaning of what was said and written. It doesn't assess faces, appearance, age, accent or voice. AI scores are a hint for a person: the employer, not an algorithm, makes the hiring decision.",
        ],
      },
      {
        title: "6. Who sees your data",
        list: [
          "Other Cadry users see your profile: name, photo, video note, job title, city, experience, skills, about text and resume. Your email, payment history and reports are visible only to you and us.",
          "A vacancy owner sees who applied, plus your video answers to its questions and their transcripts. Paid plans show who viewed your profile.",
          "Files (video notes, photos, resumes) open through long random links. Anyone who has such a link can open the file, so don't share links with people you don't trust.",
          "Providers the service can't run without: Telegram (platform, bot and payments), Anthropic (AI features), OpenAI (speech recognition for video answers), hosting and content delivery providers. Each gets only what its task needs.",
          "Authorities, only on a lawful request.",
        ],
      },
      {
        title: "7. International transfers",
        paragraphs: [
          "Telegram, Anthropic and OpenAI process data outside your country, including in the USA. By giving consent you agree to these transfers.",
        ],
      },
      {
        title: "8. How long we keep data",
        list: [
          "Your profile, video note, resume, vacancies and other service data: while your account exists. They are erased as soon as you delete the account.",
          "Database backups: up to 30 days, after which deleted data is gone from them too.",
          "Payment records (no longer linked to an account): as long as the law requires for accounting and refunds.",
          "Server logs: up to 30 days.",
        ],
      },
      {
        title: "9. Your rights",
        list: [
          "Ask what data we hold about you and get a copy: message us.",
          "Correct your data yourself in your profile, or through us.",
          "Delete your account and all data: Profile → Settings → Delete account. This also withdraws your consent and cancels an active subscription.",
          "Object to or restrict processing: message us.",
          "Complain to your country's data protection authority.",
        ],
      },
      {
        title: "10. Security",
        paragraphs: [
          "Data travels over HTTPS, file storage isn't reachable directly, and signing in only works with data signed by Telegram. No one can promise perfect protection, but we will tell affected users about a serious breach.",
        ],
      },
      {
        title: "11. Age",
        paragraphs: ["Cadry is for people aged 16 and over. If you are younger, please don't use it."],
      },
      {
        title: "12. Changes",
        paragraphs: [
          "If this policy changes materially, Cadry shows the new version and asks you to accept it next time you open it. The current version date is at the top.",
        ],
      },
    ],
  };
}

function termsRu(): LegalDocument {
  return {
    title: "Пользовательское соглашение",
    version: `Редакция от ${versionDate("ru")}`,
    intro: `Это соглашение между вами и ${LEGAL_OPERATOR.ru} об использовании Cadry: мини-приложения в Telegram, сайта и бота. Пользуясь Cadry, вы принимаете эти условия и Политику конфиденциальности.`,
    sections: [
      {
        title: "1. Что такое Cadry",
        paragraphs: [
          "Cadry помогает искать работу и сотрудников: у кандидата есть профиль с видеокружком и резюме, у работодателя — вакансии, поиск кандидатов и избранное. Мы не работодатель, не кадровое агентство и не сторона трудовых отношений между пользователями.",
        ],
      },
      {
        title: "2. Аккаунт",
        list: [
          "Аккаунт Cadry привязан к вашему аккаунту Telegram. Пользоваться Cadry можно с 16 лет.",
          "Указывайте правдивые данные о себе. На кружке должны быть вы, а не другой человек.",
          "Вы отвечаете за всё, что происходит в вашем аккаунте.",
        ],
      },
      {
        title: "3. Ваш контент",
        paragraphs: [
          "Кружок, фото, резюме, тексты и вакансии остаются вашими. Вы разрешаете нам хранить их, обрабатывать и показывать другим пользователям Cadry, пока они размещены в сервисе. Удалив контент или аккаунт, вы отзываете это разрешение.",
        ],
      },
      {
        title: "4. Что запрещено",
        list: [
          "Выдавать себя за другого человека или компанию, использовать чужие фото и видео.",
          "Размещать обнажённость, насилие, оскорбления, дискриминацию, призывы к незаконным действиям.",
          "Публиковать фейковые вакансии, брать с кандидатов деньги за трудоустройство, обучение или «оформление», вербовать в сетевой маркетинг и финансовые пирамиды.",
          "Рассылать спам, собирать данные пользователей автоматически, использовать их вне найма.",
          "Обходить ограничения тарифов и защиту сервиса, вмешиваться в его работу.",
        ],
      },
      {
        title: "5. Вакансии и найм",
        paragraphs: [
          "Работодатель сам отвечает за вакансию и за то, чтобы она соответствовала трудовому законодательству, в том числе запрету дискриминации. Мы не проверяем каждую вакансию и каждого кандидата и не гарантируем, что найм состоится.",
        ],
      },
      {
        title: "6. AI-функции",
        paragraphs: [
          "Оценки, разборы и черновики от AI могут ошибаться. Это подсказка, а не основание для решения: проверяйте выводы сами. AI оценивает только смысл ответов: видеоответы сначала переводятся в текст, внешность, лицо и голос не оцениваются.",
        ],
      },
      {
        title: "7. Платные тарифы",
        list: [
          "Тарифы Pro и Max оплачиваются в Telegram Stars. Подписка действует 30 дней и продлевается автоматически, пока вы её не отмените: Telegram → Настройки → Мои звёзды.",
          "Возврат: в течение 7 дней после оплаты, если вы не пользовались платными функциями. Напишите /paysupport в боте Cadry или " + LEGAL_CONTACT + ".",
          "Цены и состав тарифов могут меняться. Новые условия действуют со следующего продления, о них мы предупредим заранее.",
          "При удалении аккаунта подписка отменяется, оплаченный период не возвращается.",
        ],
      },
      {
        title: "8. Модерация",
        paragraphs: [
          "На любой профиль и вакансию можно пожаловаться. Если контент нарушает эти условия, мы можем скрыть его, а при серьёзных или повторных нарушениях — закрыть аккаунт. Если вы считаете решение ошибкой, напишите " + LEGAL_CONTACT + ".",
        ],
      },
      {
        title: "9. Ответственность",
        paragraphs: [
          "Cadry предоставляется «как есть». Мы стараемся, чтобы сервис работал без сбоев, но не гарантируем этого. Мы не отвечаем за действия пользователей, за содержание их профилей и вакансий и за договорённости между ними. В пределах, разрешённых законом, наша ответственность ограничена суммой, которую вы заплатили нам за последние 3 месяца.",
        ],
      },
      {
        title: "10. Прекращение",
        paragraphs: [
          "Вы можете удалить аккаунт в любой момент: Профиль → Настройки → Удалить аккаунт. Мы можем прекратить работу сервиса, предупредив пользователей не менее чем за 30 дней.",
        ],
      },
      {
        title: "11. Изменения и споры",
        paragraphs: [
          "Если условия существенно изменятся, Cadry попросит принять новую редакцию. К соглашению применяется право страны: " +
            LEGAL_JURISDICTION.ru +
            ". Споры мы сначала стараемся решить перепиской.",
          "Контакт для любых вопросов: " + LEGAL_CONTACT + ".",
        ],
      },
    ],
  };
}

function termsEn(): LegalDocument {
  return {
    title: "Terms of Use",
    version: `Version of ${versionDate("en")}`,
    intro: `These terms are an agreement between you and ${LEGAL_OPERATOR.en} about using Cadry: the Telegram mini app, the website and the bot. By using Cadry you accept them and the Privacy Policy.`,
    sections: [
      {
        title: "1. What Cadry is",
        paragraphs: [
          "Cadry helps people find jobs and hire: candidates have a profile with a video note and resume, employers have vacancies, candidate search and a shortlist. We aren't an employer or a recruiting agency, and we aren't a party to employment relations between users.",
        ],
      },
      {
        title: "2. Your account",
        list: [
          "Your Cadry account is tied to your Telegram account. You must be 16 or older.",
          "Give true information about yourself. The video note must show you, not someone else.",
          "You are responsible for everything that happens in your account.",
        ],
      },
      {
        title: "3. Your content",
        paragraphs: [
          "Your video note, photo, resume, texts and vacancies stay yours. You let us store and process them and show them to other Cadry users while they are on the service. Deleting the content or your account withdraws this permission.",
        ],
      },
      {
        title: "4. What's not allowed",
        list: [
          "Pretending to be another person or company, using other people's photos and videos.",
          "Nudity, violence, insults, discrimination, calls for illegal acts.",
          "Fake vacancies, charging candidates for a job, training or paperwork, recruiting into multi-level marketing or pyramid schemes.",
          "Spam, automated collection of user data, using it for anything other than hiring.",
          "Bypassing plan limits or the service's protection, interfering with how it works.",
        ],
      },
      {
        title: "5. Vacancies and hiring",
        paragraphs: [
          "Employers are responsible for their vacancies and for complying with employment law, including non-discrimination. We don't vet every vacancy or candidate and don't guarantee that hiring happens.",
        ],
      },
      {
        title: "6. AI features",
        paragraphs: [
          "AI scores, analyses and drafts can be wrong. They are a hint, not a basis for a decision: check them yourself. AI judges only what answers say: video answers are turned into text first, and appearance, faces and voices aren't assessed.",
        ],
      },
      {
        title: "7. Paid plans",
        list: [
          "Pro and Max are paid in Telegram Stars. A subscription lasts 30 days and renews automatically until you cancel it: Telegram → Settings → My Stars.",
          "Refunds: within 7 days of payment if you haven't used paid features. Send /paysupport to the Cadry bot or message " + LEGAL_CONTACT + ".",
          "Prices and plan contents may change. New terms apply from the next renewal, and we will tell you in advance.",
          "Deleting your account cancels the subscription; the paid period isn't refunded.",
        ],
      },
      {
        title: "8. Moderation",
        paragraphs: [
          "Any profile or vacancy can be reported. If content breaks these terms, we may hide it, and for serious or repeated violations close the account. If you think a decision is wrong, message " + LEGAL_CONTACT + ".",
        ],
      },
      {
        title: "9. Liability",
        paragraphs: [
          "Cadry is provided as is. We work to keep it running but can't guarantee it. We aren't responsible for what users do, for their profiles and vacancies, or for arrangements between them. To the extent the law allows, our liability is limited to what you paid us in the last 3 months.",
        ],
      },
      {
        title: "10. Ending",
        paragraphs: [
          "You can delete your account at any time: Profile → Settings → Delete account. We may shut the service down with at least 30 days' notice to users.",
        ],
      },
      {
        title: "11. Changes and disputes",
        paragraphs: [
          "If the terms change materially, Cadry asks you to accept the new version. These terms are governed by the law of " +
            LEGAL_JURISDICTION.en +
            ". We first try to settle any dispute by writing to each other.",
          "Contact for any question: " + LEGAL_CONTACT + ".",
        ],
      },
    ],
  };
}

const DOCUMENTS: Record<LegalDocId, Record<Language, () => LegalDocument>> = {
  privacy: { ru: privacyRu, en: privacyEn },
  terms: { ru: termsRu, en: termsEn },
};

export function getLegalDocument(id: LegalDocId, lang: Language): LegalDocument {
  return DOCUMENTS[id][lang]();
}

export const isLegalDocId = (id: string | undefined): id is LegalDocId => id === "privacy" || id === "terms";
