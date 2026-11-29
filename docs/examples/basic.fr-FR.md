# Exemples pratiques

Utilisez les chemins absolus sur l’ordinateur du Gateway. Vérifiez DocWen avec `docwen_info`, puis activez `docwen_convert` pour écrire des fichiers.

Avec `language: "auto"`, les opérations compatibles utilisent la langue de sortie enregistrée dans DocWen. Le texte du document conserve sa langue d’origine.

## Convertir un document Word en Markdown avec ses images

Vérifiez le fichier avec `docwen_inspect`.

```json
{ "file": "C:\\Documents\\report.docx" }
```

Appelez `docwen_convert` avec un nouveau dossier de sortie. L’original Word est conservé. Utilisez `overwrite: true` uniquement pour remplacer tout le contenu d’un dossier de sortie existant.

```json
{
  "inputs": [
    {
      "file": "C:\\Documents\\report.docx",
      "kind": "document",
      "role": "source",
      "logicalPath": "documents/report.docx"
    }
  ],
  "to": "md",
  "outputDir": "C:\\Documents\\report-result",
  "keepImages": true,
  "ocr": false
}
```

## Convertir un fichier Markdown et ses images en document Word

Vérifiez dans `docwen_info` que `convert.markdown_source.to_docx` est disponible. Si le Markdown contient un lien vers `assets/chart.png`, fournissez les deux fichiers à `docwen_convert`.

```json
{
  "inputs": [
    {
      "file": "C:\\Notes\\report.md",
      "kind": "document",
      "role": "source",
      "logicalPath": "documents/report.md"
    },
    {
      "file": "C:\\Images\\chart.png",
      "kind": "resource",
      "role": "linked_resource",
      "logicalPath": "documents/assets/chart.png"
    }
  ],
  "to": "docx",
  "outputDir": "C:\\Documents\\word-result"
}
```

`file` désigne l’emplacement réel du fichier. `logicalPath` permet de retrouver l’image à partir de son lien relatif. Indiquez chaque image séparément. Cette conversion intègre les images fournies sans `keepImages`. N’ajoutez d’options d’image ou d’OCR que si l’opération les propose.

Si votre application fournit déjà un document analysé et un plan de numérotation, consultez la [référence technique (en anglais)](../technical-details.md#tool-write-behavior).

## Retrouver les fichiers et vérifier leur enregistrement

Les fichiers enregistrés figurent dans `output.artifacts`. Si vous déplacez le Markdown, conservez aussi ses images et leur arborescence. Si plusieurs résultats ont la même importance, `output.preferred_artifact` peut valoir `null`.

Avec `warning` et `published`, les fichiers sont déjà enregistrés. Avec `unconfirmed`, vérifiez les chemins de récupération indiqués avant toute nouvelle tentative ou suppression. Pour signaler un problème, partagez uniquement `diagnostic_summary`. Le résultat complet peut contenir des chemins ou du texte du document.

Si `docwen_info` renvoie `docwen_machine_host_unsupported` dans un conteneur Linux, vérifiez que le processus du Gateway peut lire les listes de processus enfants dans `/proc`. Relancez la conversion sur un hôte compatible qui donne accès à ces listes.
