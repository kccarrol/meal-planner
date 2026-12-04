// Import a recipe (REC-3, M7): paste its text (works offline) or give a website address (needs the person's own helper).
// Either way the result opens in the recipe editor to be checked before it's saved.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ScreenHeader } from '../../components/ScreenHeader';
import { Banner, Button, SegmentedControl, TextArea, TextField } from '../../components/ui';
import { useSettings } from '../../data/hooks';
import { importFromUrl, ImportError, parsePastedRecipe } from '../../domain/importer';
import type { RecipeDraft } from '../../data/recipes';
import { BackLink } from './RecipeScreen';

type Way = 'paste' | 'web';

export function ImportScreen() {
  const nav = useNavigate();
  const settings = useSettings();
  const helper = settings?.importHelperUrl?.trim();
  const [way, setWay] = useState<Way>('paste');
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const review = (draft: RecipeDraft) => nav('/recipes/new', { state: { draft } });

  function readPaste() {
    const d = parsePastedRecipe(text);
    if (!d.lines.length) { setError('No ingredients found. Put each ingredient on its own line, starting with its amount.'); return; }
    review(d);
  }

  async function readWeb() {
    if (!helper) return;
    setBusy(true); setError(null);
    try { review(await importFromUrl(helper, url)); }
    catch (e) {
      if (!(e instanceof ImportError)) console.error(e);
      setError(e instanceof ImportError ? e.message : 'That page couldn’t be read. Paste the recipe’s text instead.');
    }
    finally { setBusy(false); }
  }

  return (
    <>
      <BackLink />
      <ScreenHeader title="Import a recipe" />
      <div className="flex flex-col gap-4">
        <SegmentedControl label="Import from" value={way} onChange={(v) => { setWay(v); setError(null); }}
          options={[{ value: 'paste', label: 'Paste text' }, { value: 'web', label: 'From a website' }]} />

        {way === 'paste' ? (
          <>
            <TextArea label="Recipe text" rows={12} value={text} onChange={(e) => setText(e.target.value)}
              hint="Copy the whole recipe from a website, message or note: name, ingredients and steps."
              placeholder={'Chicken rice bowls\nServes 4\n\nIngredients\n1 lb chicken thighs\n2 cups rice\n\nInstructions\n1. Cook the rice.\n2. …'} />
            {error && <Banner tone="orange" title="Couldn’t read that">{error}</Banner>}
            <Button variant="primary" block disabled={!text.trim()} onClick={readPaste}>Read recipe</Button>
          </>
        ) : helper ? (
          <>
            <TextField label="Recipe’s web address" type="url" inputMode="url" autoCapitalize="off" autoCorrect="off"
              placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
            {error && <Banner tone="orange" title="Couldn’t import it">{error}</Banner>}
            <Button variant="primary" block disabled={!url.trim() || busy} onClick={() => void readWeb()}>{busy ? 'Reading the page…' : 'Get recipe'}</Button>
            <p className="m-0 text-[13px] text-muted">Your helper fetches the page and sends back only its recipe. Recipes you import are for your own use.</p>
          </>
        ) : (
          <Banner tone="info" title="Set up your import helper first"
            action={<Link to="/settings#import" className="font-semibold text-info-ink">Set up</Link>}>
            Phones can’t read other websites directly, so this uses a tiny free helper you run yourself. It takes about 10 minutes, once. Pasting the recipe’s text works without it.
          </Banner>
        )}
        <Link to="/shared" className="text-center text-[15px] font-semibold text-brand-text no-underline">Shared from another phone’s Meal Planner? Open the file</Link>
      </div>
    </>
  );
}
