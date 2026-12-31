// What the model sees of standing orders.
import { later } from '../../../shared/later.js';
import { list, text, tool, whole } from '../tools/define.js';

const home = later.smartHome;

export const definitions = [
  tool('order', 'A standing order: something you change by yourself from now on, without asking each time. For "when nginx fails, restart it and tell me", "when a certificate ends in ten days, renew it" or "every Friday sort the receipts". What only looks and reports, such as "every morning sum up the news", a reminder or a price to watch, belongs to schedule. The person agrees once, on a card. An order with a name that is there already takes its place. schedule lists and removes orders too.', {
    name: text('A short name.'),
    on: text('Starts when this happens. Leave out when it starts at a time.', { enum: ['certificate', 'service', 'disk', 'internet', 'mail', 'page', ...(home ? ['device'] : [])] }),
    target: text(`For service: its name. For mail: the address of the sender. For page: the address. ${home ? 'For device: its id from home_list, also with a state, such as switch.pump off. ' : ''}For disk and certificate only when one of several is meant.`),
    below: whole('For certificate: days left. For disk: percent free. For internet: minutes without it.'),
    at: text('Starts at this local time, such as 16:00, on days.'),
    days: list('mon, tue, wed, thu, fri, sat, sun, or every day.'),
    what: text('What you will do, complete, with everything you need to know then. The person reads it on the card, so write it to them: "you" is the person. "Restart nginx.", "Put the receipts in your mail into Taxes." Leave out that you tell them afterwards, that is tell.'),
    may: list(`What you will need to do without asking, one line each, exactly: start certbot.service | restart nginx.service | run <command that only looks> |${home ? ' home <device id> <action> |' : ''} files <folder for new files> | move mail from <address> to <folder> | add events to <calendar>. Only what the person asked for. Everything else asks them each time.`),
    until: text('Its last day, such as 2027-01-31, or its last moment, such as 2027-01-31 18:00. For "until the end of January" or "only this week". Leave out when they name no end.'),
    tell: text('When you tell them. Without it always.', { enum: ['always', 'changes', 'problems'] }),
  }, ['name', 'what']),
  tool('by_itself', `What you do without being asked: the morning brief, looking around for news, and the quiet hours. Shows how it is set, and changes it when the person asks. Give only what changes. The brief holds the server, ${home ? 'the home, ' : ''}reminders, mail, calendar and the weather.`, {
    brief: text('The time at which the morning brief comes every day, such as 08:00, or off.'),
    weather: text('The town whose weather stands in the brief, such as Berlin or Portland, Oregon, or off.'),
    look: text('How often you look for news that matter. Alarms always come.', { enum: ['every hour', 'every 2 hours', 'every 4 hours', 'only alarms'] }),
    quiet: text('Hours without news, such as 22:00-07:00, or off.'),
  }),
  tool('pause_orders', 'Pauses standing orders at once, with what they are doing right now. For "stop all orders" or "pause nginx for now". They stay in the app, under Schedules. Only the person can start them again, there.', {
    names: list('The names of the orders. Leave out for all of them.'),
  }),
];
