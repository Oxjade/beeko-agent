// Lists that several rules go by. Each stands only here, so that no rule knows less than another.

/** Words in a path that say a file may hold a secret. For files on this server and in the cloud. */
export const TELLING = /password|passwd|secret|recovery|seed[ _-]?phrase|private[ _-]?key/i;
/** Endings of files in which plain text would be useless or do harm. */
export const PACKED = /^(pdf|docx?|odt|pages|xlsx?|ods|numbers|pptx?|key|jpe?g|png|heic|gif|webp|tiff?|mp[34]|mov|zip|gz)$/;
/** Scripts that do not put a space around every word, so words in them are looked up as they are. */
export const JOINED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** A letter of a script in which no list here knows any word. */
export const UNREAD = /[^\P{L}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Common}\p{Script=Inherited}]/u;
