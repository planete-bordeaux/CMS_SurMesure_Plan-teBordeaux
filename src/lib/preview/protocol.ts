/**
 * Messages échangés entre l'éditeur (CMS) et le script d'aperçu injecté dans la page
 * du site (public/triaina-preview.js). Le document d'aperçu tourne dans une iframe
 * « sandbox » sans accès à l'origine du CMS : tout passe par postMessage.
 */

export const PREVIEW_CHANNEL = "triaina-preview";

/** Un élément de la page, tel que décrit par le script d'aperçu. */
export type OutlineNode = {
  /** Position de l'élément dans l'ordre du document. */
  i: number;
  /** Position du dernier descendant : l'élément contient les positions i+1 … end. */
  end: number;
  tag: string;
  /** Positions de l'élément parent (début, fin) : borne des sections. */
  ps?: number;
  pe?: number;
  /** Texte de l'élément sans aucun espace (comparaison avec les valeurs des champs). */
  key?: string;
  /** Texte indicatif d'un champ de formulaire (attribut placeholder), sans espaces. */
  ph?: string;
  /** Bloc de texte « feuille » (paragraphe, titre…), candidat quand le champ est vide. */
  block?: boolean;
  /** URL d'images brutes (src, srcset, poster, fond). */
  imgs?: string[];
  /** Repère explicite posé par le site : data-triaina="textes[id=intro].texte". */
  marker?: string;
  /** Position libre : chemin du champ { x, y } (data-triaina-offset). */
  off?: string;
  /** Position libre de l'élément ou de son plus proche ancêtre : celle que « Remettre en place » concerne. */
  offIn?: string;
  /** Style réglable : chemin du champ-objet de style (data-triaina-style). */
  sty?: string;
  /** Style de l'élément ou de son plus proche ancêtre stylé. */
  styIn?: string;
};

export type BindingMode = "html" | "text" | "src" | "attr";

/** Lien entre un élément de la page et un champ du document. */
export type Binding = {
  el: number;
  path: Array<string | number>;
  mode: BindingMode;
  attr?: string;
};

/** Page → éditeur. */
export type BridgeMessage =
  | {
      channel: typeof PREVIEW_CHANNEL;
      type: "outline";
      nodes: OutlineNode[];
      title: string;
      status?: number;
      /** Le site ne répond pas à son adresse d'aperçu (adresse, code HTTP ou 0 si injoignable). */
      unreachable?: { address: string; code: number; source?: "config" | "settings" };
    }
  /** Zone cliquée ; chain : blocs (éléments de liste) qui la contiennent, du plus extérieur au plus intérieur. */
  | { channel: typeof PREVIEW_CHANNEL; type: "select"; el: number; chain?: ItemCrumb[]; sty?: string | null }
  /** Bloc entier sélectionné (clic dans son vide, Échap pour remonter d'un niveau). */
  | { channel: typeof PREVIEW_CHANNEL; type: "select-item"; item: string; label?: string; chain?: ItemCrumb[]; sty?: string | null }
  /** Fichier de l'ordinateur déposé sur une image de la page. */
  | { channel: typeof PREVIEW_CHANNEL; type: "drop-file"; el: number; file: File }
  /** Arborescence des blocs de la page (panneau Structure). */
  | { channel: typeof PREVIEW_CHANNEL; type: "tree"; items: TreeItem[] }
  /** Texte modifié directement dans la page (double-clic) : nouvelle valeur du champ lié. */
  | { channel: typeof PREVIEW_CHANNEL; type: "edit"; id: number; value: string; tag: string }
  /** Fin de la modification directe (Entrée, Échap, clic ailleurs). */
  | { channel: typeof PREVIEW_CHANNEL; type: "edit-end"; id: number }
  /** ⌘C / ⌘V dans la page, sur la zone sélectionnée. */
  | { channel: typeof PREVIEW_CHANNEL; type: "copy" | "paste"; el: number }
  /** ⌘S dans la page. */
  | { channel: typeof PREVIEW_CHANNEL; type: "save" }
  /** ⌘Z / ⇧⌘Z dans la page (hors écriture d'un texte) : annuler ou rétablir la dernière modification. */
  | { channel: typeof PREVIEW_CHANNEL; type: "undo" | "redo" }
  /** ⌘+ / ⌘− / ⌘0 dans la page : zoom de l'aperçu (géré par le cadre, pas par la page). */
  | { channel: typeof PREVIEW_CHANNEL; type: "zoom"; action: "in" | "out" | "fit" }
  /** Barre d'outils d'un élément de liste (data-triaina-item) : dupliquer, supprimer, déplacer (vers list / index). */
  | { channel: typeof PREVIEW_CHANNEL; type: "item"; action: "duplicate" | "remove" | "move"; item: string; list?: string; index?: number }
  /** Une opération de structure n'a pas pu être rejouée sur la page. */
  | { channel: typeof PREVIEW_CHANNEL; type: "structure-failed" }
  /** Élément posé librement (position relative à sa place normale, en px, vue ordinateur). */
  | { channel: typeof PREVIEW_CHANNEL; type: "offset"; path: string; x: number; y: number }
  /** Position libre demandée hors de la vue ordinateur. */
  | { channel: typeof PREVIEW_CHANNEL; type: "offset-refused" }
  /** Réglage de style fait dans la page (poignée de taille) : champ `name` du style `path`. */
  | { channel: typeof PREVIEW_CHANNEL; type: "style"; path: string; name: string; value: number }
  /** Lien cliqué : chemin dans le site, ou null pour un lien vers un autre site. */
  | { channel: typeof PREVIEW_CHANNEL; type: "navigate"; path: string | null; label?: string; direct?: boolean }
  /**
   * Sélection multiple (⌘/Ctrl ou ⇧ + clic) : zones (`el`) ou blocs entiers (`item`), dans l'ordre des clics.
   * Liste vide : retour à la sélection simple.
   */
  | { channel: typeof PREVIEW_CHANNEL; type: "multi"; items: MultiPick[] };

/** Élément d'une sélection multiple : une zone de la page (index d'élément) ou un bloc (chemin d'élément de liste). */
export type MultiPick = { el: number } | { item: string; label?: string };

/** Bloc de la page (élément de liste repéré data-triaina-item) dans le fil d'Ariane de la sélection. */
export type ItemCrumb = { item: string; label: string };
/** Bloc de la page dans l'arborescence : parent = bloc qui le contient (null : niveau de la page). */
export type TreeItem = { item: string; label: string; depth: number; parent: string | null };

/** Éditeur → page. */
export type EditorMessage =
  | {
      channel: typeof PREVIEW_CHANNEL;
      type: "bind";
      /** editable : texte modifiable directement dans la page (double-clic). */
      items: Array<{ id: number; el: number; mode: BindingMode; attr?: string; label: string; editable?: boolean }>;
      /** Libellé de l'aide affichée au survol d'un texte modifiable. */
      editHint?: string;
      /** Listes modifiables depuis la page : forme des éléments (dépôt possible entre listes de même forme). */
      lists?: Record<string, ListInfo>;
    }
  /** Position libre permise (vue ordinateur, droit d'écrire). */
  | { channel: typeof PREVIEW_CHANNEL; type: "mode"; freeMove: boolean }
  /** Positions libres en cours (la page les applique par variables CSS --triaina-x / --triaina-y). */
  | { channel: typeof PREVIEW_CHANNEL; type: "offsets"; items: Array<{ path: string; x: number; y: number }> }
  /**
   * Styles en cours : la page pose les variables CSS --triaina-<nom> sur les éléments data-triaina-style (null : retirée).
   * `resize` : le style a un réglage de taille, la page affiche une poignée sur l'élément sélectionné.
   */
  | { channel: typeof PREVIEW_CHANNEL; type: "styles"; items: StyleItem[] }
  /** Opération de structure à rejouer sur la page, une fois le contenu modifié. */
  | ({ channel: typeof PREVIEW_CHANNEL; type: "structure" } & StructureOp)
  | { channel: typeof PREVIEW_CHANNEL; type: "set"; items: Array<{ id: number; value: string }> }
  | { channel: typeof PREVIEW_CHANNEL; type: "select"; el: number | null; scroll: boolean; align?: "center" | "top" }
  | { channel: typeof PREVIEW_CHANNEL; type: "select-item"; item: string | null; scroll?: boolean }
  | { channel: typeof PREVIEW_CHANNEL; type: "outlines"; visible: boolean }
  | { channel: typeof PREVIEW_CHANNEL; type: "rescan" };

export type StyleItem = {
  path: string;
  vars: Record<string, string | null>;
  /** Réglage `taille` : poignée au coin de l'élément (changement proportionnel). */
  resize?: { name: string; min: number; max: number; value: number };
  /**
   * Réglages `largeur` / `hauteur` : poignées au milieu du bord droit / du bord bas (taille du cadre, pas du texte).
   * `px` : valeur en pixels (sinon en % de la taille d'origine) ; `value` null : réglage vide, la page part de la taille affichée.
   */
  box?: BoxHandle[];
};
export type BoxHandle = { name: string; axis: "x" | "y"; min: number; max: number; step: number; px: boolean; value: number | null };

export type ListInfo = { shape: string; dup: boolean; remove: boolean };

/** Chemins pointés (« grill.boutons.1 ») : source / élément d'origine, liste et index d'arrivée. */
export type StructureOp =
  | { op: "duplicate" | "insert-clone"; source: string; list: string; index: number }
  | { op: "remove" | "restore"; item: string }
  | { op: "move"; item: string; list: string; index: number };
