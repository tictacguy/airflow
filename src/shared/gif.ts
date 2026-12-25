/** A message in one plain line, for lists and quotes. */
export const gist = (text: string): string => gifIn(text) ? 'GIF' : text.replace(/```\w*/g, ' ').replace(/`|\*\*|^ {0,3}(#{1,6}|>) /gm, '').replace(/\s+/g, ' ').trim().slice(0, 200)
/** A message that is only one of these addresses is shown as a GIF. */
export const gifUrl = (id: string): string => `https://media.giphy.com/media/${id}/giphy.gif`
export const gifIn = (text: string): string | null => { const id = text.trim().match(/^https:\/\/media\.giphy\.com\/media\/([A-Za-z0-9]{6,40})\/giphy\.gif$/)?.[1]; return id ? gifUrl(id) : null }
