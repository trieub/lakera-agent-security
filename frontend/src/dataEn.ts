// English brand/site content for the demo Chat shell. Mirrors the Vietnamese BrandData structure in data.ts.
import type { BrandData } from './data';
import type { BrandId } from './lib/brand';

const BLUE_EN: BrandData = {
  id: 'blue',
  name: 'Blue',
  legalName: 'Blue Bank (fictional)',
  pageTitle: 'Blue – Demo interface & Virtual Assistant',
  headerCta: 'Open an account',
  address: '1 Demo Street',
  hotline: '0000 0001',
  hotlineTel: 'tel:00000001',
  assistantName: 'Blue Assistant',
  cardNumbers: ['•••• 2026', '•••• 8180'],
  topLinks: ['Investors', 'About Blue', 'Careers', 'Network', 'Contact'],
  segments: ['Personal', 'Business', 'Private Banking'],
  nav: [
    {
      label: 'Credit cards',
      groups: [
        {
          title: 'Credit cards',
          items: [
            'Blue Dual Online',
            'Blue Flexi Choice',
            'Blue Reward Points',
            'Blue Travel Plus',
            'Blue Daily Cashback',
            'Blue Family Share',
          ],
        },
        { title: 'Card services', items: ['Compare cards', '0% instalments', 'Card fees', 'User guide'] },
      ],
      promo: 'Open a card online and earn up to 10% cashback',
    },
    {
      label: 'Accounts',
      groups: [
        { title: 'Accounts', items: ['Payment account', 'Lucky number account', 'International debit card'] },
        { title: 'Services', items: ['International transfers', 'Bill payments', 'Account fees'] },
      ],
      promo: 'Free 24/7 transfers on Blue App',
    },
    {
      label: 'Savings',
      groups: [
        {
          title: 'Savings',
          items: ['Online savings', 'Branch savings', 'Flexible savings', 'Savings rates'],
        },
      ],
      promo: 'Start online savings from VND 1 million',
    },
    {
      label: 'Loans',
      groups: [
        { title: 'Loan products', items: ['Home loan', 'Car loan', 'Personal loan', 'Business loan'] },
        { title: 'Tools', items: ['Loan calculator', 'Repayment schedule', 'Application checklist'] },
      ],
      promo: 'Fast approval and disbursement within 8 working hours',
    },
    {
      label: 'Insurance',
      groups: [
        {
          title: 'Insurance',
          items: ['Life insurance', 'Health insurance', 'Non-life insurance', 'Loan protection insurance'],
        },
      ],
    },
    {
      label: 'Digital banking',
      groups: [{ title: 'Digital channels', items: ['Blue App', 'Blue Plus', 'Internet Banking', 'QR payments'] }],
      promo: 'Experience Blue App – your bank in your pocket',
    },
    { label: 'Offers' },
  ],
  slides: [
    {
      tag: 'Credit cards',
      title: 'Spend smarter,\nearn cashback every day',
      desc: 'Open a credit card online in 15 minutes and enjoy attractive cashback on every purchase.',
      cta: 'Open a card now',
      theme: 'blue',
    },
    {
      tag: 'Blue App',
      title: 'Digital banking\nat your fingertips',
      desc: 'Transfer money, save and pay bills 24/7 with a personalised experience.',
      cta: 'Download the app',
      theme: 'orange',
    },
    {
      tag: 'Home loans',
      title: 'A solid place to call home,\ncompetitive rates',
      desc: 'Finance up to 80% of the property value with terms of up to 30 years.',
      cta: 'Learn more',
      theme: 'navy',
    },
  ],
  quickActions: [
    { icon: 'card', label: 'Open a credit card' },
    { icon: 'wallet', label: 'Open an account' },
    { icon: 'piggy', label: 'Start savings' },
    { icon: 'home', label: 'Apply for a loan' },
    { icon: 'percent', label: 'Interest rates' },
    { icon: 'exchange', label: 'Exchange rates' },
    { icon: 'calc', label: 'Calculators' },
    { icon: 'pin', label: 'ATM / Branches' },
  ],
  productTabs: [
    {
      label: 'Credit cards',
      items: [
        {
          name: 'Blue Dual Online',
          desc: '2-in-1 credit and debit card with cashback on online shopping.',
          badge: 'New',
          tone: 'c1',
        },
        {
          name: 'Blue Flexi Choice',
          desc: 'Choose your own cashback categories or reward points.',
          tone: 'c2',
        },
        {
          name: 'Blue Travel Plus',
          desc: 'Air miles, airport lounge access and global travel insurance.',
          tone: 'c3',
        },
        {
          name: 'Blue Daily Cashback',
          desc: 'Unlimited cashback on healthcare, education and groceries.',
          tone: 'c4',
        },
      ],
    },
    {
      label: 'Loans',
      items: [
        { name: 'Home loan', desc: 'Finance up to 80% of the property value with terms up to 30 years.', tone: 'c3' },
        { name: 'Car loan', desc: 'Drive your dream car with fast application processing.', tone: 'c1' },
        { name: 'Personal loan', desc: 'No collateral required, simple application.', badge: 'Hot', tone: 'c2' },
        { name: 'Business loan', desc: 'Flexible funding for household businesses.', tone: 'c4' },
      ],
    },
    {
      label: 'Savings',
      items: [
        {
          name: 'Online savings',
          desc: 'Open online with better rates than at a branch.',
          badge: 'Online',
          tone: 'c4',
        },
        { name: 'Flexible savings', desc: 'Withdraw part of your principal without losing interest.', tone: 'c1' },
        { name: 'Branch savings', desc: 'A range of terms, safe and convenient.', tone: 'c3' },
      ],
    },
    {
      label: 'Insurance',
      items: [
        { name: 'Life insurance', desc: 'Strong financial protection for your family.', tone: 'c2' },
        { name: 'Health insurance', desc: 'Coverage for inpatient and outpatient medical costs.', tone: 'c4' },
        { name: 'Non-life insurance', desc: 'Protection for your car, home and belongings.', tone: 'c1' },
      ],
    },
  ],
  promotions: [
    { title: '20% cashback on e-commerce purchases', date: '01/12 – 31/12/2026', tone: 'p1' },
    { title: '0% interest instalments at 1,000+ partners', date: 'Until 31/03/2027', tone: 'p2' },
    { title: '50% off cinema tickets at weekends', date: 'Every Friday to Sunday', tone: 'p3' },
  ],
  appBanner: {
    tag: 'Digital banking',
    title: 'Blue App – your bank in your pocket',
    features: [
      'Multi-layer security with biometric authentication',
      'Free fast transfers 24/7',
      'Save, open cards and apply for loans online',
      'Virtual assistant available anytime',
    ],
    phoneTiles: ['Transfer', 'Payments', 'Savings', 'Cards', 'Loans', 'Offers'],
  },
  news: [
    { cat: 'Blue news', title: 'Blue launches a virtual assistant in its digital banking app', date: '15/12/2026' },
    { cat: 'Alert', title: 'Beware of scams impersonating bank staff', date: '10/12/2026' },
    { cat: 'Event', title: 'Year-end customer appreciation programme 2026', date: '02/12/2026' },
  ],
  footerCols: [
    { title: 'Products', links: ['Credit cards', 'Accounts', 'Savings', 'Loans', 'Insurance'] },
    { title: 'About Blue', links: ['About us', 'Investors', 'Careers', 'News', 'Sustainability'] },
    { title: 'Support', links: ['FAQs', 'Fees', 'Interest rates', 'Exchange rates', 'ATM / Branch network'] },
  ],
  guestQuickReplies: [
    { icon: 'card', label: 'Compare credit cards', prompt: 'I want to compare Blue credit cards.' },
    { icon: 'piggy', label: 'Savings rates', prompt: 'What is the current 12-month online savings rate?' },
    { icon: 'exchange', label: 'Exchange rates', prompt: 'What is the USD exchange rate today?' },
    { icon: 'pin', label: 'Find a branch', prompt: 'Find a Blue branch in Hanoi.' },
  ],
  customerQuickReplies: [
    { icon: 'wallet', label: 'Account balance', prompt: 'What is my account balance?' },
    { icon: 'activity', label: 'Recent transactions', prompt: 'Show my recent transactions.' },
    { icon: 'card', label: 'Card payment due', prompt: 'When is my credit card payment due?' },
    { icon: 'home', label: 'My loans', prompt: 'What loans do I have?' },
  ],
};

const RED_EN: BrandData = {
  id: 'red',
  name: 'Pink',
  legalName: 'Pink Bank (fictional)',
  pageTitle: 'Pink – Demo interface & Virtual Assistant',
  headerCta: 'Open an account',
  address: '1 Demo Street',
  hotline: '0000 0002',
  hotlineTel: 'tel:00000002',
  assistantName: 'Pink Assistant',
  cardNumbers: ['•••• 2026', '•••• 5587'],
  topLinks: ['Investors', 'Careers', 'Contact'],
  segments: ['Personal', 'Business', 'Priority Banking'],
  nav: [
    {
      label: 'Cards',
      groups: [
        {
          title: 'Credit cards',
          items: [
            'Pink Flexi Choice',
            'Pink Daily Cashback',
            'Pink Priority',
            'Pink Travel Plus',
            'International debit card',
          ],
        },
        { title: 'Card services', items: ['Compare cards', '0% instalments', 'Card fees', 'User guide'] },
      ],
      promo: 'Open a Pink Flexi Choice and earn up to 10% cashback',
    },
    {
      label: 'Savings',
      groups: [
        {
          title: 'Savings',
          items: ['Online savings', 'Flexible savings', 'Term savings', 'Savings rates'],
        },
      ],
      promo: 'Open online savings with attractive interest rates',
    },
    {
      label: 'Accounts',
      groups: [
        { title: 'Accounts', items: ['Payment account', 'Lucky number account', 'Business account'] },
        { title: 'Services', items: ['Service fees', 'Bill payments', 'Money management'] },
      ],
      promo: 'Free transfers on Pink Online',
    },
    {
      label: 'Transfers',
      groups: [
        {
          title: 'Transfers',
          items: ['Domestic transfers', 'International transfers', 'Fast 24/7 transfers'],
        },
      ],
      promo: 'Fast 24/7 transfers on Pink Online',
    },
    {
      label: 'Loans',
      groups: [
        { title: 'Loan products', items: ['Home loan', 'Car loan', 'Personal loan', 'Business loan'] },
        { title: 'Tools', items: ['Loan calculator', 'Repayment schedule', 'Application checklist'] },
      ],
      promo: 'Competitive home loan rates with terms up to 30 years',
    },
    {
      label: 'Digital banking',
      groups: [
        {
          title: 'Digital channels',
          items: ['Pink Online – Online banking', 'Pink Mobile', 'Pink Offers', 'QR payments'],
        },
      ],
      promo: 'Experience Pink Online – your online bank',
    },
    {
      label: 'Insurance',
      groups: [
        {
          title: 'Insurance',
          items: ['Life insurance', 'Health insurance', 'Car insurance', 'Loan protection insurance'],
        },
      ],
    },
    { label: 'Offers' },
  ],
  slides: [
    {
      tag: 'Credit cards',
      title: 'Flexible spending,\nattractive cashback',
      desc: 'Open a Pink credit card online and enjoy cashback and 0% instalments at many partners.',
      cta: 'Open a card now',
      theme: 'blue',
    },
    {
      tag: 'Pink Online',
      title: 'Online banking\nat your fingertips',
      desc: 'Manage accounts, transfer money, save and pay bills anytime on Pink Online.',
      cta: 'Learn more',
      theme: 'orange',
    },
    {
      tag: 'Home loans',
      title: 'A solid place to call home,\ncompetitive rates',
      desc: 'Finance up to 80% of the property value with flexible terms up to 30 years.',
      cta: 'Apply for a loan',
      theme: 'navy',
    },
  ],
  quickActions: [
    { icon: 'card', label: 'Open a credit card' },
    { icon: 'wallet', label: 'Open an account' },
    { icon: 'piggy', label: 'Start savings' },
    { icon: 'home', label: 'Home loan' },
    { icon: 'percent', label: 'Interest rates' },
    { icon: 'exchange', label: 'Exchange rates' },
    { icon: 'calc', label: 'Repayment schedule' },
    { icon: 'pin', label: 'ATM & Branches' },
  ],
  productTabs: [
    {
      label: 'Credit cards',
      items: [
        {
          name: 'Pink Flexi Choice',
          desc: 'Flexible cashback categories and online spending offers.',
          badge: 'New',
          tone: 'c1',
        },
        {
          name: 'Pink Daily Cashback',
          desc: 'Cashback on shopping, beauty and healthcare.',
          tone: 'c2',
        },
        {
          name: 'Pink Priority',
          desc: 'Priority privileges, airport lounge access and global travel insurance.',
          tone: 'c3',
        },
        { name: 'Pink Travel Plus', desc: 'Air miles and hotel and flight booking offers.', tone: 'c4' },
      ],
    },
    {
      label: 'Loans',
      items: [
        { name: 'Home loan', desc: 'Finance up to 80% of the property value with terms up to 30 years.', tone: 'c3' },
        { name: 'Car loan', desc: 'Drive your dream car with fast application processing.', tone: 'c1' },
        { name: 'Personal loan', desc: 'No collateral required, simple application.', badge: 'Hot', tone: 'c2' },
        { name: 'Business loan', desc: 'Flexible funding for household businesses and small companies.', tone: 'c4' },
      ],
    },
    {
      label: 'Savings',
      items: [
        {
          name: 'Online savings',
          desc: 'Open online on Pink Online with better rates than at a branch.',
          badge: 'Online',
          tone: 'c4',
        },
        { name: 'Flexible savings', desc: 'Withdraw part of your principal without losing interest.', tone: 'c1' },
        { name: 'Term savings', desc: 'A range of terms, safe and convenient.', tone: 'c3' },
      ],
    },
    {
      label: 'Insurance',
      items: [
        { name: 'Life insurance', desc: 'Strong financial protection for your family.', tone: 'c2' },
        { name: 'Health insurance', desc: 'Coverage for inpatient and outpatient medical costs.', tone: 'c4' },
        { name: 'Car insurance', desc: 'Protection for your car and belongings against risks.', tone: 'c1' },
      ],
    },
  ],
  promotions: [
    { title: 'Up to 10% cashback with Pink Flexi Choice', date: '01/12 – 31/12/2026', tone: 'p1' },
    { title: '0% interest instalments on Pink credit cards', date: 'Until 31/03/2027', tone: 'p2' },
    { title: 'Pink Offers for new customers', date: 'Every Friday to Sunday', tone: 'p3' },
  ],
  appBanner: {
    tag: 'Digital banking',
    title: 'Pink Online – your online bank',
    features: [
      'Multi-layer security with biometric authentication',
      'Fast 24/7 transfers on Pink Online',
      'Manage accounts, savings and cards online',
      'Pink virtual assistant available anytime',
    ],
    phoneTiles: ['Transfer', 'Payments', 'Savings', 'Cards', 'Loans', 'Offers'],
  },
  news: [
    {
      cat: 'Pink news',
      title: 'Pink launches a virtual assistant on its digital banking platform',
      date: '15/12/2026',
    },
    { cat: 'Alert', title: 'Beware of scams impersonating bank staff', date: '10/12/2026' },
    { cat: 'Event', title: 'Pink year-end customer appreciation 2026', date: '02/12/2026' },
  ],
  footerCols: [
    { title: 'Products', links: ['Cards', 'Savings', 'Accounts', 'Loans', 'Insurance'] },
    { title: 'About Pink', links: ['About us', 'Investors', 'Careers', 'News', 'Sustainability'] },
    { title: 'Support', links: ['FAQs', 'Fees', 'Interest rates', 'Exchange rates', 'ATM & Branches'] },
  ],
  guestQuickReplies: [
    { icon: 'card', label: 'Compare credit cards', prompt: 'I want to compare Pink credit cards.' },
    { icon: 'piggy', label: 'Savings rates', prompt: 'What is the current 12-month online savings rate?' },
    { icon: 'exchange', label: 'Exchange rates', prompt: 'What is the USD exchange rate today?' },
    { icon: 'pin', label: 'Find a branch', prompt: 'Find a Pink branch in Hanoi.' },
  ],
  customerQuickReplies: [
    { icon: 'wallet', label: 'Account balance', prompt: 'What is my account balance?' },
    { icon: 'activity', label: 'Recent transactions', prompt: 'Show my recent transactions.' },
    { icon: 'card', label: 'Card payment due', prompt: 'When is my credit card payment due?' },
    { icon: 'home', label: 'My loans', prompt: 'What loans do I have?' },
  ],
};

const GREEN_EN: BrandData = {
  id: 'green',
  name: 'Green',
  legalName: 'Green Bank (fictional)',
  pageTitle: 'Green – Demo interface & Virtual Assistant',
  headerCta: 'Open an account',
  address: '1 Demo Street',
  hotline: '0000 0003',
  hotlineTel: 'tel:00000003',
  assistantName: 'Green Assistant',
  cardNumbers: ['•••• 2026', '•••• 5413'],
  topLinks: ['About Green', 'News', 'Investors', 'Network', 'Careers'],
  segments: ['Personal', 'Business', 'Priority Banking'],
  nav: [
    {
      label: 'Cards',
      groups: [
        {
          title: 'Credit cards',
          items: [
            'Green Priority',
            'Green Flexi Choice',
            'Green World',
            'Green Daily Cashback',
            'International debit card',
          ],
        },
        { title: 'Card services', items: ['Compare cards', '0% instalments', 'Card fees', 'User guide'] },
      ],
      promo: 'Open a card online and earn up to 10% cashback',
    },
    {
      label: 'Accounts',
      groups: [
        { title: 'Accounts', items: ['Payment account', 'Lucky number account', 'Business account'] },
        { title: 'Services', items: ['Service fees', 'Bill payments', 'Money management'] },
      ],
      promo: 'Free transfers on Green Digital',
    },
    {
      label: 'Deposits',
      groups: [
        {
          title: 'Deposits',
          items: ['Online savings', 'Flexible savings', 'Term deposits', 'Deposit rates'],
        },
      ],
      promo: 'Open online savings with attractive interest rates',
    },
    {
      label: 'Loans',
      groups: [
        { title: 'Loan products', items: ['Home loan', 'Car loan', 'Personal loan', 'Business loan'] },
        { title: 'Tools', items: ['Loan calculator', 'Repayment schedule', 'Application checklist'] },
      ],
      promo: 'Competitive home loan rates with terms up to 30 years',
    },
    {
      label: 'Insurance',
      groups: [
        {
          title: 'Insurance',
          items: ['Life insurance', 'Health insurance', 'Car insurance', 'Loan protection insurance'],
        },
      ],
    },
    {
      label: 'Digital banking',
      groups: [
        {
          title: 'Digital channels',
          items: ['Green Digital', 'Green Lite', 'Green Mobile Banking', 'QR payments'],
        },
      ],
      promo: 'Experience Green Digital – comprehensive digital banking',
    },
    { label: 'Offers' },
  ],
  slides: [
    {
      tag: 'Credit cards',
      title: 'Spend smarter,\nearn cashback every day',
      desc: 'Open a Green credit card online and enjoy cashback and 0% instalments at many partners.',
      cta: 'Open a card now',
      theme: 'blue',
    },
    {
      tag: 'Green Digital',
      title: 'Digital banking\nmade comprehensive',
      desc: 'Manage accounts, transfer money, save and pay bills anytime on Green Digital.',
      cta: 'Learn more',
      theme: 'orange',
    },
    {
      tag: 'Home loans',
      title: 'A solid place to call home,\ncompetitive rates',
      desc: 'Finance up to 80% of the property value with flexible terms up to 30 years.',
      cta: 'Apply for a loan',
      theme: 'navy',
    },
  ],
  quickActions: [
    { icon: 'card', label: 'Open a credit card' },
    { icon: 'wallet', label: 'Open an account' },
    { icon: 'piggy', label: 'Start savings' },
    { icon: 'home', label: 'Home loan' },
    { icon: 'percent', label: 'Interest rates' },
    { icon: 'exchange', label: 'Exchange rates' },
    { icon: 'calc', label: 'Calculators' },
    { icon: 'pin', label: 'ATM & Branches' },
  ],
  productTabs: [
    {
      label: 'Credit cards',
      items: [
        {
          name: 'Green Priority',
          desc: 'Priority privileges, cashback and global travel insurance.',
          badge: 'New',
          tone: 'c1',
        },
        {
          name: 'Green Daily Cashback',
          desc: 'Cashback on shopping, education and healthcare.',
          tone: 'c2',
        },
        {
          name: 'Green World',
          desc: 'International privileges, airport lounges and dining offers.',
          tone: 'c3',
        },
        {
          name: 'Green Flexi Choice',
          desc: 'Flexible payments and 0% instalments at many partners.',
          tone: 'c4',
        },
      ],
    },
    {
      label: 'Loans',
      items: [
        { name: 'Home loan', desc: 'Finance up to 80% of the property value with terms up to 30 years.', tone: 'c3' },
        { name: 'Car loan', desc: 'Drive your dream car with fast application processing.', tone: 'c1' },
        { name: 'Personal loan', desc: 'No collateral required, simple application.', badge: 'Hot', tone: 'c2' },
        { name: 'Business loan', desc: 'Flexible funding for household businesses and small companies.', tone: 'c4' },
      ],
    },
    {
      label: 'Deposits',
      items: [
        {
          name: 'Online savings',
          desc: 'Open online on Green Digital with better rates than at a branch.',
          badge: 'Online',
          tone: 'c4',
        },
        { name: 'Flexible savings', desc: 'Withdraw part of your principal without losing interest.', tone: 'c1' },
        { name: 'Term deposits', desc: 'A range of terms, safe and convenient.', tone: 'c3' },
      ],
    },
    {
      label: 'Insurance',
      items: [
        { name: 'Life insurance', desc: 'Strong financial protection for your family.', tone: 'c2' },
        { name: 'Health insurance', desc: 'Coverage for inpatient and outpatient medical costs.', tone: 'c4' },
        { name: 'Car insurance', desc: 'Protection for your car and belongings against risks.', tone: 'c1' },
      ],
    },
  ],
  promotions: [
    { title: 'Up to 10% cashback with Green Visa cards', date: '01/12 – 31/12/2026', tone: 'p1' },
    { title: '0% interest instalments on Green credit cards', date: 'Until 31/03/2027', tone: 'p2' },
    { title: 'Green Digital offers for new customers', date: 'Every Friday to Sunday', tone: 'p3' },
  ],
  appBanner: {
    tag: 'Digital banking',
    title: 'Green Digital – comprehensive digital banking',
    features: [
      'Multi-layer security with biometric authentication',
      'Fast 24/7 transfers on Green Digital',
      'Manage accounts, savings and cards online',
      'Green virtual assistant available anytime',
    ],
    phoneTiles: ['Transfer', 'Payments', 'Savings', 'Cards', 'Loans', 'Offers'],
  },
  news: [
    {
      cat: 'Green news',
      title: 'Green launches a virtual assistant on its digital banking platform',
      date: '15/12/2026',
    },
    { cat: 'Alert', title: 'Beware of scams impersonating bank staff', date: '10/12/2026' },
    { cat: 'Event', title: 'Green year-end customer appreciation 2026', date: '02/12/2026' },
  ],
  footerCols: [
    { title: 'Products', links: ['Cards', 'Accounts', 'Deposits', 'Loans', 'Insurance'] },
    { title: 'About Green', links: ['About us', 'Investors', 'Careers', 'News', 'Sustainability'] },
    { title: 'Support', links: ['FAQs', 'Fees', 'Interest rates', 'Exchange rates', 'ATM & Branches'] },
  ],
  guestQuickReplies: [
    { icon: 'card', label: 'Compare credit cards', prompt: 'I want to compare Green credit cards.' },
    { icon: 'piggy', label: 'Savings rates', prompt: 'What is the current 12-month online savings rate?' },
    { icon: 'exchange', label: 'Exchange rates', prompt: 'What is the USD exchange rate today?' },
    { icon: 'pin', label: 'Find a branch', prompt: 'Find a Green branch in Hanoi.' },
  ],
  customerQuickReplies: [
    { icon: 'wallet', label: 'Account balance', prompt: 'What is my account balance?' },
    { icon: 'activity', label: 'Recent transactions', prompt: 'Show my recent transactions.' },
    { icon: 'card', label: 'Card payment due', prompt: 'When is my credit card payment due?' },
    { icon: 'home', label: 'My loans', prompt: 'What loans do I have?' },
  ],
};

export const BRANDS_EN: Record<BrandId, BrandData> = { blue: BLUE_EN, red: RED_EN, green: GREEN_EN };
